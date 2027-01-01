// Replacing the encryption key without losing stored tokens: a versioned value, a key ring (current + older keys), and a re-encryption pass that is safe to run again.
// The rotation test uses its OWN scratch table, never the shared test database's real token columns.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const env = require('../../src/config/env');
const enc = require('../../src/utils/tokenEncryption.util');
const rot = require('../../src/services/encryptionRotation.service');
const registry = require('../../src/config/encryptedColumns');
const { sequelize } = h;

const newKey = () => crypto.randomBytes(32).toString('hex');
const realKey = env.encryptionKey; const realPrev = env.encryptionPreviousKeys;
const setRing = (current, previous = []) => { env.encryptionKey = current; env.encryptionPreviousKeys = previous.join(','); };
// the original format, exactly as the old code wrote it
const legacy = (hex, plain) => { const iv = crypto.randomBytes(12); const c = crypto.createCipheriv('aes-256-gcm', Buffer.from(hex, 'hex'), iv); const e = Buffer.concat([c.update(plain, 'utf8'), c.final()]); return `${iv.toString('hex')}:${c.getAuthTag().toString('hex')}:${e.toString('hex')}`; };

after(async () => { setRing(realKey, realPrev ? realPrev.split(',') : []); await sequelize.close(); });
afterEach(() => setRing(realKey, realPrev ? realPrev.split(',') : []));

describe('the stored format', () => {
  test('a new value names its key; the same text twice differs; it reads back', () => {
    const a = enc.encrypt('secret-token'); const b = enc.encrypt('secret-token');
    assert.match(a, /^v2:[0-9a-f]{8}:[0-9a-f]{24}:[0-9a-f]{32}:[0-9a-f]+$/); assert.notEqual(a, b);
    assert.equal(a.split(':')[1], enc.currentKeyId()); assert.equal(enc.decrypt(a), 'secret-token'); assert.equal(enc.decrypt(b), 'secret-token');
    assert.equal(enc.decrypt(enc.encrypt('')), '', 'an empty string round-trips'); assert.equal(enc.decrypt(enc.encrypt('ünï ✓ 日本')), 'ünï ✓ 日本');
  });
  test('a value written by the OLD code (no key named) still reads, and is reported as needing re-encryption', () => {
    const old = legacy(env.encryptionKey, 'old-token'); assert.equal(enc.decrypt(old), 'old-token');
    assert.equal(enc.keyIdOf(old), 'original'); assert.equal(enc.needsRekey(old), true); assert.equal(enc.needsRekey(enc.encrypt('x')), false);
  });
  test('the key id reveals no key and is stable', () => { const id = enc.currentKeyId(); assert.match(id, /^[0-9a-f]{8}$/); assert.ok(!env.encryptionKey.includes(id)); assert.equal(enc.currentKeyId(), id); });
  test('tampering, truncation and junk are refused, never returned as text', () => {
    const v = enc.encrypt('abc'); const parts = v.split(':');
    parts[4] = parts[4].replace(/.$/, (c) => (c === '0' ? '1' : '0')); assert.throws(() => enc.decrypt(parts.join(':')));
    for (const bad of ['', null, undefined, 42, 'plain text', 'v2:zz', 'v2:12345678:00:00', 'a:b:c', 'v3:12345678:aa:bb:cc']) assert.throws(() => enc.decrypt(bad), /cannot be decrypted|not in a format|empty/, String(bad));
    assert.equal(enc.keyIdOf('plain text'), 'unreadable'); assert.equal(enc.needsRekey('plain text'), false);
  });
});

describe('the key ring', () => {
  test('after the key is replaced and the old one is kept as previous, old values (both formats) and new values all read', () => {
    const k1 = newKey(); const k2 = newKey(); setRing(k1);
    const v2old = enc.encrypt('written-with-k1'); const orig = legacy(k1, 'original-with-k1'); const id1 = enc.currentKeyId();
    setRing(k2, [k1]);
    assert.equal(enc.decrypt(v2old), 'written-with-k1'); assert.equal(enc.decrypt(orig), 'original-with-k1');
    assert.notEqual(enc.currentKeyId(), id1); assert.equal(enc.encrypt('new').split(':')[1], enc.currentKeyId(), 'new values use the new key');
    assert.equal(enc.keyIdOf(v2old), id1); assert.equal(enc.needsRekey(v2old), true); assert.equal(enc.needsRekey(orig), true); assert.equal(enc.previousKeyCount(), 1);
  });
  test('changing the key WITHOUT keeping the old one is refused in plain words, never garbage', () => {
    const k1 = newKey(); setRing(k1); const v = enc.encrypt('t'); const orig = legacy(k1, 't'); const id1 = enc.currentKeyId();
    setRing(newKey());
    assert.throws(() => enc.decrypt(v), (e) => e.code === 'ENCRYPTION_KEY_UNKNOWN' && e.message.includes(id1) && /ENCRYPTION_PREVIOUS_KEYS/.test(e.message));
    assert.throws(() => enc.decrypt(orig), (e) => e.code === 'ENCRYPTION_KEY_UNKNOWN' && /ENCRYPTION_PREVIOUS_KEYS/.test(e.message));
  });
  test('with several old keys, a value is read with whichever one wrote it', () => {
    const [a, b, c] = [newKey(), newKey(), newKey()]; setRing(a); const va = enc.encrypt('A'); setRing(b); const vb = enc.encrypt('B'); const lb = legacy(b, 'LB');
    setRing(c, [a, b]); assert.deepEqual([enc.decrypt(va), enc.decrypt(vb), enc.decrypt(lb)], ['A', 'B', 'LB']);
    setRing(c, [b, a]); assert.deepEqual([enc.decrypt(va), enc.decrypt(vb), enc.decrypt(lb)], ['A', 'B', 'LB'], 'the order of the old keys does not matter');
  });
  test('a malformed ring is refused up front, naming the problem and never printing a key', () => {
    const k = newKey();
    for (const [cur, prev, re] of [[undefined, [], /ENCRYPTION_KEY is missing or invalid/], ['short', [], /ENCRYPTION_KEY is missing or invalid/], [k, ['nothex'], /entry 1 is not a 64-character hex/], [k, [k], /same key/], [k, [newKey(), newKey().replace(/./, 'z')], /entry 2/]]) {
      setRing(cur, prev); assert.throws(() => enc.assertKeyRing(), (e) => re.test(e.message) && !e.message.includes(k), JSON.stringify([cur, prev]).slice(0, 60));
    }
    const dup = newKey(); setRing(k, [dup, dup]); assert.throws(() => enc.assertKeyRing(), /same key/);
    setRing(k, [` ${newKey()} ,\n${newKey()}`]); assert.doesNotThrow(() => enc.assertKeyRing()); assert.equal(enc.previousKeyCount(), 2, 'spaces, commas and new lines separate old keys');
  });
});

describe('re-encrypting what is stored', () => {
  const T = `tmp_rot_${Date.now()}`; const cols = [{ table: T, column: 'secret' }];
  before(async () => { await sequelize.query(`CREATE TABLE \`${T}\` (id INT AUTO_INCREMENT PRIMARY KEY, secret TEXT NULL, other TEXT NULL)`); });
  after(async () => { await sequelize.query(`DROP TABLE IF EXISTS \`${T}\``); });
  beforeEach(async () => { await sequelize.query(`DELETE FROM \`${T}\``); });
  const put = async (secret) => (await sequelize.query(`INSERT INTO \`${T}\` (secret, other) VALUES (?, 'untouched')`, { replacements: [secret] }))[0];
  const get = async (id) => (await sequelize.query(`SELECT secret, other FROM \`${T}\` WHERE id = ?`, { replacements: [id], type: 'SELECT' }))[0];

  test('a dry run counts and changes nothing; --apply moves every value to the new key; a second run finds nothing to do', async () => {
    const k1 = newKey(); const k2 = newKey(); setRing(k1);
    const ids = [await put(enc.encrypt('one')), await put(legacy(k1, 'two')), await put(null)];
    setRing(k2, [k1]); const before = await Promise.all(ids.map(get));
    const dry = await rot.rotate({ apply: false, columns: cols });
    assert.equal(dry.totals.rows, 2); assert.equal(dry.totals.wouldRewrite, 2); assert.equal(dry.totals.rewritten, 0); assert.equal(dry.done, false);
    assert.deepEqual(await Promise.all(ids.map(get)), before, 'a dry run writes nothing');
    const r = await rot.rotate({ apply: true, columns: cols, batch: 1 });
    assert.equal(r.totals.rewritten, 2); assert.equal(r.totals.unreadable, 0); assert.equal(r.done, true);
    const cur = enc.currentKeyId();
    assert.equal(enc.keyIdOf((await get(ids[0])).secret), cur); assert.equal(enc.keyIdOf((await get(ids[1])).secret), cur);
    assert.equal(enc.decrypt((await get(ids[0])).secret), 'one'); assert.equal(enc.decrypt((await get(ids[1])).secret), 'two'); assert.equal((await get(ids[2])).secret, null);
    assert.equal((await get(ids[0])).other, 'untouched', 'only the named column is touched');
    const again = await rot.rotate({ apply: true, columns: cols }); assert.equal(again.totals.rewritten, 0); assert.equal(again.totals.onCurrent, 2); assert.equal(again.done, true);
    setRing(k2); assert.equal(enc.decrypt((await get(ids[1])).secret), 'two', 'once done, the old key is no longer needed');
  });
  test('a value that cannot be read is reported (table, column, row, no secret), left exactly as it was, and the run is not "done"', async () => {
    const k1 = newKey(); setRing(k1); const good = await put(enc.encrypt('ok')); const lost = await put(legacy(newKey(), 'from a key nobody has')); const junk = await put('not encrypted at all');
    setRing(newKey(), [k1]); const lostBefore = await get(lost);
    const r = await rot.rotate({ apply: true, columns: cols });
    assert.equal(r.totals.rewritten, 1); assert.equal(r.totals.unreadable, 2, 'both the value from an unknown key and the one that is not ciphertext at all'); assert.equal(r.done, false);
    assert.deepEqual(await get(lost), lostBefore, 'the unreadable value is untouched');
    assert.deepEqual(r.failures.map((f) => f.id).sort(), [lost, junk].sort()); assert.equal(r.failures.find((f) => f.id === lost).reason, 'ENCRYPTION_KEY_UNKNOWN'); assert.equal(r.failures.find((f) => f.id === junk).reason, 'ENCRYPTED_VALUE_INVALID'); assert.deepEqual(await get(junk), { secret: 'not encrypted at all', other: 'untouched' }); assert.equal(r.failures[0].table, T); assert.ok(!JSON.stringify(r).includes('from a key nobody has'));
    assert.equal(enc.decrypt((await get(good)).secret), 'ok');
    assert.equal(r.byKey.unreadable, 1, 'and the report counts what is not ciphertext at all');
  });
  test('a value refreshed by the app while the pass runs is not overwritten with the stale copy', async () => {
    const k1 = newKey(); setRing(k1); const id = await put(enc.encrypt('stale')); setRing(newKey(), [k1]);
    const fresh = enc.encrypt('fresh-token-from-a-refresh');
    const realQuery = sequelize.query.bind(sequelize); let injected = false;
    sequelize.query = async (sql, opts) => { if (!injected && /^UPDATE/.test(String(sql))) { injected = true; await realQuery(`UPDATE \`${T}\` SET secret = ? WHERE id = ?`, { replacements: [fresh, id] }); } return realQuery(sql, opts); };
    let r; try { r = await rot.rotate({ apply: true, columns: cols }); } finally { sequelize.query = realQuery; }
    assert.equal(r.totals.changedMeanwhile, 1); assert.equal(r.totals.rewritten, 0); assert.equal(r.done, false, 'not done: run it again');
    assert.equal(enc.decrypt((await get(id)).secret), 'fresh-token-from-a-refresh');
    const again = await rot.rotate({ apply: true, columns: cols }); assert.equal(again.done, true);
  });
  test('the start-up probe is quiet when everything reads and names the rows when the key was changed without keeping the old one', async () => {
    const k1 = newKey(); setRing(k1); const id = await put(enc.encrypt('t'));
    assert.deepEqual((await rot.probe({ columns: cols })).unreadable, []);
    setRing(newKey()); const p = await rot.probe({ columns: cols });
    assert.deepEqual(p.unreadable.map((u) => [u.table, u.id, u.reason]), [[T, id, 'ENCRYPTION_KEY_UNKNOWN']]);
  });
});

describe('every encrypted column is on the list', () => {
  test('the list names real columns, and every access_token / refresh_token column in the database is on it', async () => {
    const [db] = await sequelize.query('SELECT DATABASE() d', { type: 'SELECT' }); const schema = Object.values(db)[0];
    const real = await sequelize.query('SELECT table_name t, column_name c FROM information_schema.columns WHERE table_schema = ?', { replacements: [schema], type: 'SELECT' });
    const has = new Set(real.map((r) => `${r.t || r.T || r.TABLE_NAME}.${r.c || r.C || r.COLUMN_NAME}`));
    for (const { table, column } of registry) assert.ok(has.has(`${table}.${column}`), `${table}.${column} does not exist`);
    const listed = new Set(registry.map((r) => `${r.table}.${r.column}`));
    const tokens = [...has].filter((k) => /\.(access_token|refresh_token)$/.test(k) && !k.startsWith('refresh_tokens.'));
    for (const k of tokens) assert.ok(listed.has(k), `${k} looks like a stored token but is not in config/encryptedColumns.js, so rotation would leave it on the old key`);
  });
  test('every service that writes an encrypted value writes only to listed columns (encrypt( is used only for these models)', () => {
    const { execSync } = require('child_process');
    const files = execSync("grep -rln 'encrypt(' src --include=*.js | grep -v tokenEncryption.util", { cwd: require('path').join(__dirname, '../..') }).toString().trim().split('\n').sort();
    assert.deepEqual(files, ['src/services/admin/access.service.js', 'src/services/aiDebugCapture.service.js', 'src/services/encryptionRotation.service.js', 'src/services/googleAds.service.js', 'src/services/metaAds.service.js', 'src/services/socialAccount.service.js', 'src/services/storeConnections.service.js'], 'a new service that encrypts something: add its column to config/encryptedColumns.js, then to this list');
  });
});

describe('what the running app does with old and new values', () => {
  test('the readiness check rejects a malformed key and flags a rotation in progress', () => {
    const ready = require('../../src/services/billingReadiness.service');
    const base = { nodeEnv: 'production', clientUrl: 'https://a.example.com', payments: { provider: 'none' }, seller: {}, email: { provider: 'smtp' }, billing: { defaultMode: 'enforce' } };
    assert.equal(ready.configFindings({ ...base, encryptionKey: 'short' }).find((i) => i.id === 'encryption-key-format').level, 'fail');
    assert.equal(ready.configFindings({ ...base, encryptionKey: newKey() }).find((i) => i.id === 'encryption-key-format'), undefined);
    assert.equal(ready.configFindings({ ...base, encryptionKey: newKey(), encryptionPreviousKeys: newKey() }).find((i) => i.id === 'encryption-rotation').level, 'warn');
    assert.equal(ready.configFindings({ ...base, encryptionKey: newKey() }).find((i) => i.id === 'encryption-rotation'), undefined);
  });
});
