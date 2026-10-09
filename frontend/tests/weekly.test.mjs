import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const a = await import('../src/utils/analytics.js');
const { NAV_SECTIONS } = await import('../src/constants/navigation.js');
const SRC = join(import.meta.dirname, '..', 'src');
const read = (p) => readFileSync(join(SRC, p), 'utf8');
const rep = (i, extra = {}) => ({ id: i, periodStart: '2026-09-01', periodEnd: '2026-09-07', whatHappened: `Reach grew ${i}. Then more.`, why: 'Because posts went up.', whatWeLearned: 'Carousels win.', whatToDoNext: 'Post more.', ...extra });

describe('weekly reports inside Analytics', () => {
  test('latest report is whole, in the report’s own four parts', () => {
    const r = a.weeklyReports([rep(9)]); assert.equal(r.latest.id, 9); assert.deepEqual(r.latest.parts.map((p) => p.key), ['whatHappened', 'why', 'whatWeLearned', 'whatToDoNext']);
    assert.equal(r.latest.parts[0].text, 'Reach grew 9. Then more.'); assert.equal(r.latest.period, 'Sep 1, 2026 to Sep 7, 2026'); assert.deepEqual(r.earlier, []);
  });
  test('empty parts are left out, never shown as dashes or invented', () => {
    const r = a.weeklyReports([rep(1, { why: null, whatWeLearned: '  ' })]); assert.deepEqual(r.latest.parts.map((p) => p.key), ['whatHappened', 'whatToDoNext']);
  });
  test('earlier reports are the next eight, newest first, each with a one-sentence headline', () => {
    const r = a.weeklyReports(Array.from({ length: 12 }, (_, i) => rep(i))); assert.equal(r.latest.id, 0); assert.equal(r.earlier.length, 8); assert.equal(r.earlier[0].id, 1); assert.equal(r.earlier[0].headline, 'Reach grew 1.');
  });
  test('nothing in, nothing out', () => { for (const v of [undefined, null, []]) assert.deepEqual(a.weeklyReports(v), { latest: null, earlier: [] }); });
  test('a report without dates still has a label', () => { assert.equal(a.weeklyReports([{ id: 1, whatHappened: 'x.' }]).latest.period, 'Undated'); });
});

describe('placement', () => {
  const block = read('components/analytics/WeeklyReportsBlock.js'); const page = read('pages/analytics/reports.js');
  test('reports tab uses the existing query and mutation; no new generation logic or endpoint', () => {
    assert.match(block, /useGetWeeklyReportsQuery/); assert.match(block, /useGenerateWeeklyReportMutation/); assert.match(block, /skip: !organizationId/); assert.ok(!/fetch\(|axios|baseQuery/.test(block));
    assert.match(page, /<WeeklyReportsBlock organizationId=\{organizationId\}/); assert.match(page, /<GenerateReport organizationId=\{organizationId\}/);
  });
  test('Home latest-report summary stays and now opens Analytics → Reports', () => { const h = read('components/home/Report.js'); assert.match(h, /useGetWeeklyReportsQuery/); assert.match(h, /href: '\/analytics\/reports'/); assert.ok(!/href: '\/weekly-reports'/.test(h)); });
  test('Weekly Reports is not a primary item: Reports is a tab; the old address still exists and redirects there', () => {
    const an = NAV_SECTIONS.find((s) => s.key === 'analytics'); assert.ok(an.items.some((i) => i.href === '/analytics/reports' && !i.more));
    assert.ok(!an.items.some((i) => i.href === '/weekly-reports')); assert.match(read('pages/weekly-reports/index.js'), /<LegacyRedirect from="\/weekly-reports" \/>/);
    for (const s of NAV_SECTIONS.filter((x) => x.key !== 'analytics')) assert.ok(!s.items.some((i) => i.href === '/weekly-reports'));
  });
});
