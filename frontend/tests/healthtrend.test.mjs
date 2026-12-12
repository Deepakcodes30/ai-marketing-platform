import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const t = await import('../src/utils/healthTrend.js');
const SRC = join(import.meta.dirname, '..', 'src');
const sc = (id, overallScore, createdAt, trigger) => ({ id, overallScore, createdAt, supportingData: trigger ? { trigger } : {} });
const NOW = Date.parse('2026-12-12T10:00:00Z');

describe('the change since last time', () => {
  test('up, down, the same, and nothing to compare', () => {
    assert.deepEqual(t.changeSince([sc(2, 78, '2026-12-10'), sc(1, 70, '2026-12-03')]).delta, 8);
    assert.equal(t.changeText(t.changeSince([sc(2, 78, '2026-12-10'), sc(1, 70, '2026-12-03')])), 'Up 8 since the last score');
    assert.equal(t.changeText(t.changeSince([sc(2, 60, '2026-12-10'), sc(1, 70, '2026-12-03')])), 'Down 10 since the last score');
    assert.equal(t.changeText(t.changeSince([sc(2, 70, '2026-12-10'), sc(1, 70, '2026-12-03')])), 'No change since the last score');
    assert.equal(t.changeSince([sc(1, 70, '2026-12-03')]), null); assert.equal(t.changeSince([]), null); assert.equal(t.changeSince(undefined), null); assert.equal(t.changeText(null), '');
  });
});

describe('how a score came about', () => {
  test('automatic, by hand, or unknown for older ones', () => {
    assert.equal(t.triggerLabel(sc(1, 1, 'x', 'scheduled')), 'Recorded automatically'); assert.equal(t.triggerLabel(sc(1, 1, 'x', 'manual')), 'Calculated by you');
    assert.equal(t.triggerLabel(sc(1, 1, 'x')), ''); assert.equal(t.triggerLabel(null), '');
  });
  test('when the next one is expected', () => {
    assert.match(t.nextAutoText(null, NOW), /within a day/);
    assert.match(t.nextAutoText(sc(1, 1, '2026-12-11T10:00:00Z'), NOW), /around \S+ \S+\./);
    assert.match(t.nextAutoText(sc(1, 1, '2026-12-01T10:00:00Z'), NOW), /within a day/);
  });
});

describe('the trend line', () => {
  test('oldest first, on a fixed 0-100 scale', () => {
    const pts = t.trendPoints([sc(3, 80, 'c'), sc(2, 40, 'b'), sc(1, 40, 'a')]); assert.deepEqual(pts.map((p) => p.id), [1, 2, 3]);
    assert.equal(t.sparklinePoints([{ score: 100 }, { score: 0 }], 100, 50, 0), '0.0,0.0 100.0,50.0');
    assert.equal(t.sparklinePoints([{ score: 50 }, { score: 50 }, { score: 50 }], 100, 50, 0).split(' ').every((p) => p.endsWith(',25.0')), true);
    assert.equal(t.sparklinePoints([{ score: 50 }]), null); assert.equal(t.sparklinePoints([]), null);
    assert.equal(t.sparklinePoints([{ score: 500 }, { score: -5 }], 100, 50, 0), '0.0,0.0 100.0,50.0');
    assert.deepEqual(t.trendPoints(null), []);
  });
});

describe('the Health history screen', () => {
  test('says it records itself, and shows the change, the trend and how each score came about', () => {
    const panel = readFileSync(join(SRC, 'components/analytics/panels/HealthScorePanel.js'), 'utf8');
    for (const id of ['health-auto', 'health-change', 'health-trend', 'data-trigger']) assert.match(panel, new RegExp(id));
    assert.match(panel, /recorded automatically/);
  });
});
