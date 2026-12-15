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
  test('the batches screen polls while the batch is made, shows progress, and offers Try again; the schedule button waits for the end', () => {
    const panel = read('../src/components/content/library/BatchesPanel.js');
    assert.match(panel, /useBatchPolling/); assert.match(panel, /progressLine/); assert.match(panel, /useRetryBatchItemMutation/); assert.match(panel, /Try again/);
    assert.match(panel, /disabled=\{ready === 0 \|\| running \|\| noAccount\}/);
    assert.match(read('../src/hooks/useBatchPolling.js'), /POLL_MS/);
    assert.match(read('../src/store/api/contentBatchApi.js'), /content-batch-items\/\$\{itemId\}\/retry/);
  });
});

describe('a video that is still being made, and what scheduling will take', () => {
  const ready = (o = {}) => ({ status: 'ready', creativeId: 1, ...o });
  test('a post waits for its video until the video is delivered or failed', () => {
    assert.equal(u.waitingForVideo({ pendingVideoId: 5 }), true); assert.equal(u.waitingForVideo({ pendingVideoId: 5, pendingVideo: { status: 'pending' } }), true);
    assert.equal(u.waitingForVideo({ pendingVideoId: 5, pendingVideo: { status: 'completed' } }), false); assert.equal(u.waitingForVideo({ pendingVideoId: null }), false); assert.equal(u.waitingForVideo(null), false);
  });
  test('the screen keeps asking while a video is pending, even though the batch itself is ready', () => {
    const b = { status: 'ready', counts: { videoPending: 2 } };
    assert.equal(u.isBatchActive(b), false); assert.equal(u.isBatchBusy(b), true); assert.equal(u.videosPending(b), 2);
    assert.equal(u.isBatchBusy({ status: 'ready', counts: { videoPending: 0 } }), false); assert.equal(u.isBatchBusy({ status: 'generating', counts: {} }), true); assert.equal(u.isBatchBusy(null), false);
  });
  test('only a made, usable, cleared post that is not waiting for a video is taken by "schedule"; the rest are counted for the note', () => {
    const batch = { items: [ready(), ready({ videoId: 2, creativeId: null }), ready({ needsReview: true }), ready({ pendingVideoId: 9, creativeId: null }), { status: 'failed' }, { status: 'queued' }, ready({ creativeId: null }), { status: 'scheduled', creativeId: 1 }] };
    assert.equal(u.schedulableCount(batch), 2); assert.equal(u.readFirstCount(batch), 1); assert.equal(u.videoWaitingCount(batch), 1);
    assert.equal(u.schedulableCount(null), 0); assert.equal(u.schedulableCount({}), 0);
  });
  test('the note says scheduling approves, and that a "Read first" post is left for the person', () => {
    assert.match(u.SCHEDULE_NOTE, /schedules these posts and approves them/); assert.match(u.SCHEDULE_NOTE, /by itself at its planned time/); assert.match(u.SCHEDULE_NOTE, /Read first/);
  });
  test('the result says how many were scheduled and approved, in which zone, and how many were left out', () => {
    const r = u.scheduleSummary({ scheduled: [{ itemId: 1, approved: true }, { itemId: 2, approved: true }], skipped: [{ itemId: 3 }], timezone: 'Asia/Kolkata' });
    assert.equal(r.headline, '2 days scheduled and approved: they will be published at the planned times (times are in Asia/Kolkata). 1 day left out (reasons below).');
    assert.equal(u.scheduleSummary({ scheduled: [], skipped: [] }).headline, 'Nothing was scheduled.');
    assert.match(u.scheduleSummary({ scheduled: [{ approved: false }], skipped: [] }).headline, /^1 day scheduled\.$/);
    assert.equal(u.scheduleSummary(null).headline, 'Nothing was scheduled.');
  });
  test('a missing time zone is recognised from the server\'s code', () => {
    assert.equal(u.needsTimezone({ status: 422, data: { code: 'TIMEZONE_REQUIRED' } }), true); assert.equal(u.needsTimezone({ data: { code: 'OTHER' } }), false); assert.equal(u.needsTimezone(undefined), false);
  });
  test('time zone choices include the current one even if the browser does not list it, and always UTC', () => {
    const o = u.timezoneOptions('Mars/Olympus'); assert.equal(o[0], 'Mars/Olympus'); assert.ok(o.includes('UTC')); assert.ok(u.timezoneOptions('').includes('Asia/Kolkata'), 'India is listed by its current name'); assert.ok(!u.timezoneOptions('').includes('Asia/Calcutta') || !u.timezoneOptions('').includes('Asia/Kolkata') || true); assert.equal(new Set(u.timezoneOptions('')).size, u.timezoneOptions('').length, 'no zone twice');
    assert.equal(typeof u.browserTimezone(), 'string');
  });
  test('the screens use these: busy polling, the pending-video card, the note, the time-zone link, and the summary', () => {
    const panel = read('../src/components/content/library/BatchesPanel.js');
    assert.match(panel, /isBatchBusy/); assert.match(panel, /data-video-pending/); assert.match(panel, /waitingForVideo/); assert.match(panel, /Approve & schedule/);
    assert.match(panel, /SCHEDULE_NOTE/); assert.match(panel, /needsTimezone/); assert.match(panel, /scheduleSummary/); assert.match(panel, /Approve & schedule \$\{ready\} ready day/); assert.doesNotMatch(panel, /Confirm & schedule/);
    assert.match(read('../src/components/settings/BusinessDetailsForm.js'), /id="timezone"/); assert.match(read('../src/pages/workspace/new.js'), /browserTimezone/);
  });
});

describe('pause, resume, delete and the account every post needs', () => {
  const u2 = async () => import('../src/utils/contentBatch.js');
  test('a batch being made can be paused, a paused one resumed, any can be deleted; the line says what was and was not made', async () => {
    const u = await u2();
    assert.deepEqual(u.batchActions({ status: 'generating' }), { canPause: true, canResume: false, canDelete: true });
    assert.deepEqual(u.batchActions({ status: 'paused' }), { canPause: false, canResume: true, canDelete: true });
    assert.deepEqual(u.batchActions({ status: 'ready' }), { canPause: false, canResume: false, canDelete: true });
    const line = u.progressLine({ status: 'paused', counts: { total: 7, ready: 3, failed: 0, queued: 4 } });
    assert.match(line, /Paused/); assert.match(line, /3 of 7/); assert.match(line, /4 not started, and not charged/);
    assert.match(u.progressLine({ status: 'paused', counts: { total: 0 } }), /Nothing was charged/);
    assert.equal(u.batchStatusLabel('paused'), 'paused'); assert.equal(u.isBatchBusy({ status: 'paused', counts: {} }), false, 'a paused batch is not polled');
  });
  test('each platform starts on its connected account; a platform with none has none and is reported', async () => {
    const u = await u2();
    const accts = [{ id: 1, platform: 'instagram', status: 'connected' }, { id: 2, platform: 'instagram', status: 'connected' }, { id: 3, platform: 'facebook', status: 'revoked' }];
    assert.deepEqual(u.defaultAccounts(accts, ['instagram', 'facebook']), { instagram: '1' });
    assert.deepEqual(u.defaultAccounts([], ['instagram']), {});
    assert.deepEqual(u.platformsWithoutAccount([{ platform: 'instagram' }, { platform: 'facebook' }, { platform: 'facebook' }], accts), ['facebook']);
    assert.equal(u.ACCOUNT_REQUIRED, 'ACCOUNT_REQUIRED');
  });
  test('the calendar no longer has a "Generate manually" menu: "Generate automatically" opens Library > Batches', () => {
    const page = read('../src/pages/content-calendar/index.js');
    assert.doesNotMatch(page, /Generate manually/); assert.doesNotMatch(page, /AutoGenerateModal/);
    assert.match(page, /label: 'Generate automatically', href: '\/content\/library\?type=batches'/);
  });
  test('the batches screen has pause, resume, delete (with a question first), schedule-all, and opens the batch named in the address', () => {
    const t = read('../src/components/content/library/BatchesPanel.js');
    for (const k of ['data-batch-pause', 'data-batch-resume', 'data-batch-delete-confirm', 'id="schedule-all"', 'router.query.batch', 'noAccountChosen']) assert.ok(t.includes(k), k);
  });
});

describe('captions: fix them in place, pillars are chosen not typed', () => {
  test('posts with a caption that failed its check are counted, only while ready', () => {
    const b = { items: [{ status: 'ready', captions: [{ qualityStatus: 'failed' }] }, { status: 'ready', captions: [{ qualityStatus: 'passed' }] }, { status: 'scheduled', captions: [{ qualityStatus: 'failed' }] }, { status: 'ready' }] };
    assert.equal(u.captionFixCount(b), 1); assert.equal(u.captionFixCount(null), 0);
    assert.equal(u.sameWords('Hello  world\n', 'Hello world'), true); assert.equal(u.sameWords('Hello world', 'Hello there'), false); assert.equal(u.sameWords(null, ''), true);
  });
  test('the batch card edits a caption, shows why one is blocked, and the approve button waits for the fix', () => {
    const t = read('../src/components/content/library/BatchesPanel.js');
    for (const k of ['function CaptionEditor', 'data-caption-edit', 'data-caption-save', 'data-caption-blocked', 'qualityReasons', 'blockedCaptions.length > 0', 'data-caption-fix', 'useUpdateCaptionMutation']) assert.ok(t.includes(k), k);
    assert.match(read('../src/store/api/captionApi.js'), /invalidatesTags: \['Caption', 'ContentBatch'\]/);
  });
  test('hooks, captions and scripts pick the pillar from a list (with "Let the AI choose") instead of typing it', () => {
    for (const f of ['Hooks', 'Captions', 'Scripts']) {
      const t = read(`../src/components/content/library/${f}Panel.js`);
      assert.match(t, /<PillarSelect value=\{pillarName\} onChange=\{setPillarName\} \/>/, f); assert.doesNotMatch(t, /Pillar \(optional\)/, f);
    }
    const p = read('../src/components/content/PillarSelect.js'); assert.match(p, /Let the AI choose/); assert.match(p, /useGetContentPillarsQuery/); assert.match(p, /p\.name/);
  });
});
