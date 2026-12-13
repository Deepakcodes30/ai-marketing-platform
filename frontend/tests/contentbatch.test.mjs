import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const u = await import('../src/utils/contentBatch.js');
const read = (p) => fs.readFileSync(new URL(p, import.meta.url), 'utf8');
const batch = (status, counts, extra = {}) => ({ id: 1, status, counts: { total: 0, queued: 0, generating: 0, ready: 0, failed: 0, needsReview: 0, ...counts }, ...extra });

describe('what the person is told while a batch is made in the background', () => {
  test('a batch that has no days yet is being planned', () => {
    assert.equal(u.progressLine(batch('generating', {})), 'Planning your days…');
    assert.equal(u.progressOf(batch('generating', {})).planning, true);
    assert.equal(u.progressOf(batch('generating', { total: 3, queued: 3 })).planning, false);
  });
  test('while posts are made: how many are done, and how many failed', () => {
    assert.equal(u.progressLine(batch('generating', { total: 7, ready: 3, queued: 3, generating: 1 })), 'Making your posts… 3 of 7 done');
    assert.equal(u.progressLine(batch('generating', { total: 7, ready: 3, failed: 1, queued: 2, generating: 1 })), 'Making your posts… 4 of 7 done (1 failed)');
  });
  test('when it ends: all made, some failed, none made, or no plan', () => {
    assert.equal(u.progressLine(batch('ready', { total: 5, ready: 5 })), 'All 5 posts are made.');
    assert.match(u.progressLine(batch('ready', { total: 5, ready: 5, needsReview: 2 })), /2 should be read/);
    assert.match(u.progressLine(batch('partial', { total: 5, ready: 4, failed: 1 })), /4 of 5 posts are ready; 1 failed.*try the failed ones again/);
    assert.match(u.progressLine(batch('failed', { total: 3, failed: 3 })), /None of the 3 posts could be made/);
    assert.match(u.progressLine(batch('failed', {}, { errorMessage: 'planner down' })), /plan could not be made: planner down/);
    assert.match(u.progressLine(batch('failed', {})), /Nothing was charged/);
  });
  test('only a generating batch is polled', () => {
    assert.equal(u.isBatchActive(batch('generating', {})), true);
    for (const s of ['ready', 'partial', 'failed']) assert.equal(u.isBatchActive(batch(s, {})), false, s);
    assert.equal(u.isBatchActive(null), false);
  });
  test('the status chip says what happened in words', () => {
    assert.equal(u.batchStatusLabel('partial'), 'some failed');
    assert.equal(u.batchStatusLabel('generating'), 'making…');
    assert.equal(u.batchStatusLabel('ready'), 'ready');
  });
});

describe('one post in the list', () => {
  test('waiting, being written, failed and made', () => {
    assert.equal(u.itemState({ status: 'queued' }).kind, 'waiting');
    assert.equal(u.itemState({ status: 'generating' }).kind, 'working');
    assert.deepEqual(u.itemState({ status: 'failed', errorMessage: 'Not enough credits' }), { kind: 'failed', label: 'Not enough credits' });
    assert.match(u.itemState({ status: 'failed' }).label, /could not be made/);
    for (const s of ['ready', 'approved', 'scheduled']) assert.equal(u.itemState({ status: s }).kind, 'done', s);
  });
  test('only a failed post can be tried again', () => {
    assert.equal(u.canRetry({ status: 'failed' }), true);
    for (const s of ['queued', 'generating', 'ready', 'scheduled']) assert.equal(u.canRetry({ status: s }), false, s);
  });
});

describe('the screens use it', () => {
  test('both screens poll while the batch is made, show progress, and offer Try again; the schedule button waits for the end', () => {
    const panel = read('../src/components/content/library/BatchesPanel.js');
    const cal = read('../src/pages/content-calendar/index.js');
    for (const src of [panel, cal]) {
      assert.match(src, /useBatchPolling/); assert.match(src, /progressLine/); assert.match(src, /useRetryBatchItemMutation/); assert.match(src, /Try again/);
    }
    assert.match(cal, /disabled=\{readyCount === 0 \|\| batchRunning\}/);
    assert.match(read('../src/hooks/useBatchPolling.js'), /POLL_MS/);
    assert.match(read('../src/store/api/contentBatchApi.js'), /content-batch-items\/\$\{itemId\}\/retry/);
  });
});
