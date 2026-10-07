const h = require('../helpers/db');
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const lease = require('../../src/services/schedulerLease.service');
const runner = require('../../src/services/schedulerRunner.service');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sql = (s, r) => h.sequelize.query(s, { replacements: r });
const holderOf = async (name) => (await sql('SELECT holder FROM scheduler_leases WHERE name = ?', [name]))[0][0].holder;
beforeEach(() => sql('DELETE FROM scheduler_leases'));
after(() => h.sequelize.close());

describe('scheduler lease: only one instance holds a job at a time', () => {
  test('exactly one of eight simultaneous acquirers wins', async () => {
    const wins = (await Promise.all(Array.from({ length: 8 }, (_, i) => lease.acquire('t1', `h${i}`, { ttlMs: 5000 })))).filter(Boolean);
    assert.equal(wins.length, 1);
  });
  test('exactly one wins the takeover of an expired lease, and the fencing token goes up', async () => {
    await lease.acquire('t1', 'first', { ttlMs: 5000 });
    await sql("UPDATE scheduler_leases SET expires_at = NOW(3) - INTERVAL 5 SECOND WHERE name = 't1'");
    const wins = (await Promise.all(Array.from({ length: 8 }, (_, i) => lease.acquire('t1', `g${i}`, { ttlMs: 5000 })))).filter(Boolean);
    assert.equal(wins.length, 1);
    assert.equal(wins[0].token, 2);
  });
  test('a live lease cannot be taken', async () => {
    await lease.acquire('t1', 'a', { ttlMs: 60000 });
    assert.equal(await lease.acquire('t1', 'b', { ttlMs: 60000 }), null);
  });
  test('a holder that lost the lease cannot renew or release it', async () => {
    await lease.acquire('t1', 'old', { ttlMs: 5000 });
    await sql("UPDATE scheduler_leases SET expires_at = NOW(3) - INTERVAL 5 SECOND WHERE name = 't1'");
    await lease.acquire('t1', 'new', { ttlMs: 5000 });
    assert.equal(await lease.renew('t1', 'old', 1, 5000), false);
    assert.equal(await lease.renew('t1', 'new', 1, 5000), false, 'right holder, stale token');
    assert.equal(await lease.renew('t1', 'new', 2, 5000), true);
    await lease.release('t1', 'old', 1, { status: 'ok' });
    assert.equal(await lease.acquire('t1', 'late', { ttlMs: 1000 }), null, 'a stranger releasing changes nothing');
    assert.equal(await holderOf('t1'), 'new');
  });
  test('the minimum gap stops a job starting again right after it finished', async () => {
    const l = await lease.acquire('t1', 'x', { ttlMs: 1000 });
    await lease.release('t1', 'x', l.token, { status: 'ok', durationMs: 5 });
    assert.equal(await lease.acquire('t1', 'y', { ttlMs: 1000, minGapMs: 60000 }), null);
    assert.ok(await lease.acquire('t1', 'y', { ttlMs: 1000, minGapMs: 0 }));
  });
});

describe('scheduler runner', () => {
  test('three competing instances, one tick: the job runs once, a second tick does not repeat it', async () => {
    let runs = 0;
    const job = async () => { runs += 1; await sleep(150); return 'done'; };
    const res = await Promise.all(['A', 'B', 'C'].map((hd) => runner.runExclusive('t5', job, { holder: hd, ttlMs: 3000, minGapMs: 10000 })));
    assert.equal(runs, 1);
    assert.equal(res.filter((r) => r.ran).length, 1);
    await Promise.all(['A', 'B', 'C'].map((hd) => runner.runExclusive('t5', job, { holder: hd, ttlMs: 3000, minGapMs: 10000 })));
    assert.equal(runs, 1);
    const st = (await lease.status()).find((s) => s.name === 't5');
    assert.equal(st.last_status, 'ok');
    assert.equal(st.running, false);
    await sql("UPDATE scheduler_leases SET last_finished_at = NOW(3) - INTERVAL 20 SECOND WHERE name = 't5'");
    await runner.runExclusive('t5', job, { holder: 'B', ttlMs: 3000, minGapMs: 10000 });
    assert.equal(runs, 2, 'once the gap has passed it may run again');
  });
  test('a failing job is recorded, releases the lease, and is not retried in a loop', async () => {
    const bad = await runner.runExclusive('t6', async () => { throw new Error('boom'); }, { ttlMs: 3000, minGapMs: 10000 });
    assert.equal(bad.error, 'boom');
    const st = (await lease.status()).find((s) => s.name === 't6');
    assert.equal(st.last_status, 'failed');
    assert.equal(st.last_error, 'boom');
    assert.equal(st.running, false);
  });
  test('a job longer than the lease keeps it (heartbeat): nobody sneaks in', async () => {
    let intruders = 0; let stop = false; let poll;
    await runner.runExclusive('t7', async () => {
      poll = (async () => { while (!stop) { if (await lease.acquire('t7', 'intruder', { ttlMs: 600 })) intruders += 1; await sleep(80); } })();
      await sleep(1800); stop = true; await poll;
    }, { holder: 'long', ttlMs: 600, heartbeatMs: 150 });
    assert.equal(intruders, 0);
  });
  test('fencing: a job that loses its lease mid-run finds out and stops before its next step', async () => {
    let stepsAfterLoss = 0; let threw = null;
    await runner.runExclusive('t8', async (ctx) => {
      for (let i = 0; i < 20; i++) {
        if (i === 3) { await sql("UPDATE scheduler_leases SET expires_at = NOW(3) - INTERVAL 5 SECOND WHERE name = 't8'"); await lease.acquire('t8', 'usurper', { ttlMs: 60000 }); }
        try { ctx.assertHeld(); } catch (e) { threw = e; break; }
        if (i > 3) stepsAfterLoss += 1;
        await sleep(120);
      }
    }, { holder: 'victim', ttlMs: 600, heartbeatMs: 100 });
    assert.equal(threw?.code, 'LEASE_LOST');
    assert.ok(stepsAfterLoss <= 2, `${stepsAfterLoss} steps after losing the lease`);
    const st = (await lease.status()).find((s) => s.name === 't8');
    assert.equal(st.holder, 'usurper', 'the new holder is not disturbed by the old one finishing');
    assert.equal(st.running, true);
  });
});
