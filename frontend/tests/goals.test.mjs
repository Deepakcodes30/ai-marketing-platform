import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const g = await import('../src/utils/goals.js');
const SRC = join(import.meta.dirname, '..', 'src');

describe('goal phases on screen', () => {
  test('every phase the server can send has a name and a style', () => {
    for (const p of ['current', 'upcoming', 'ended', 'paused', 'completed', 'archived']) {
      assert.equal(g.PHASES[p].length, 2, p);
      assert.ok(g.phaseNote(p).length > 10, `${p} explains itself`);
    }
  });

  test('a goal with no phase (an older response) is shown as current, not hidden', () => {
    assert.equal(g.phaseOf({}), 'current');
    assert.equal(g.phaseOf({ phase: 'nonsense' }), 'current');
    assert.equal(g.phaseOf(null), 'current');
  });

  test('goals are grouped into what the AI uses, what needs a decision, and archived', () => {
    const goals = [
      { id: 1, phase: 'current' }, { id: 2, phase: 'upcoming' }, { id: 3, phase: 'ended' },
      { id: 4, phase: 'paused' }, { id: 5, phase: 'completed' }, { id: 6, phase: 'archived' },
    ];
    const out = g.groupGoals(goals);
    assert.deepEqual(out.live.map((x) => x.id), [1, 2]);
    assert.deepEqual(out.finished.map((x) => x.id), [3, 4, 5]);
    assert.deepEqual(out.archived.map((x) => x.id), [6]);
    assert.deepEqual(g.groupGoals(), { live: [], finished: [], archived: [] });
  });

  test('an ended goal says the AI stopped using it and how to bring it back', () => {
    assert.match(g.phaseNote('ended'), /AI has stopped using/);
    assert.match(g.phaseNote('ended'), /Extend the date/);
  });
});

describe('what a person can do with a goal', () => {
  const statuses = (a) => [a.primary.status, ...a.secondary.map((s) => s.status)];

  test('a live goal: complete is the main action; pause and archive are in the menu', () => {
    const a = g.statusActions('current');
    assert.deepEqual([a.primary.label, a.primary.status], ['Mark complete', 'completed']);
    assert.deepEqual(a.secondary.map((s) => s.status), ['paused', 'archived']);
  });

  test('an ended goal can be completed or archived (extending its date is a separate control)', () => {
    assert.deepEqual(statuses(g.statusActions('ended')), ['completed', 'archived']);
  });

  test('a paused, completed or archived goal can come back', () => {
    for (const p of ['paused', 'completed', 'archived']) assert.equal(g.statusActions(p).primary.status, 'active', p);
  });

  test('every status the screen can set is one the server accepts', () => {
    const accepted = new Set(['active', 'paused', 'completed', 'archived']);
    for (const p of Object.keys(g.PHASES)) for (const s of statuses(g.statusActions(p))) assert.ok(accepted.has(s), `${p} -> ${s}`);
  });
});

describe('the goal pages use it', () => {
  const list = readFileSync(join(SRC, 'pages/marketing-goals/index.js'), 'utf8');
  const detail = readFileSync(join(SRC, 'pages/marketing-goals/[id].js'), 'utf8');
  test('the list shows each goal\'s phase and groups them, with archived goals tucked away', () => {
    assert.match(list, /groupGoals\(goals\)/);
    assert.match(list, /PHASES\[phaseOf\(goal\)\]/);
    assert.match(list, /Show.*archived/s);
  });
  test('the detail page can change the status and the target date', () => {
    assert.match(detail, /useUpdateMarketingGoalMutation/);
    assert.match(detail, /statusActions\(phase\)/);
    assert.match(detail, /targetDate: newDate/);
  });
});
