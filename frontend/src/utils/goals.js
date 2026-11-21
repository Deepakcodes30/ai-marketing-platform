// What a marketing goal's status means on screen. The server decides the phase (from the status the person chose and today's date, see
// backend/src/utils/goalStatus.util.js); this only names it and says what the person can do next.

export const PHASES = {
  current: ['Current', 'bg-emerald-50 text-emerald-700'],
  upcoming: ['Starts later', 'bg-primary-50 text-primary-700'],
  ended: ['Ended', 'bg-amber-50 text-amber-700'],
  paused: ['Paused', 'bg-gray-100 text-gray-600'],
  completed: ['Completed', 'bg-emerald-50 text-emerald-700'],
  archived: ['Archived', 'bg-gray-100 text-gray-500'],
};

export const phaseOf = (goal) => (PHASES[goal && goal.phase] ? goal.phase : 'current');

// Goals the AI is using or will use soon, goals that need a decision or are finished, and archived ones.
export const groupGoals = (goals = []) => {
  const group = { live: [], finished: [], archived: [] };
  for (const g of goals) {
    const p = phaseOf(g);
    if (p === 'current' || p === 'upcoming') group.live.push(g);
    else if (p === 'archived') group.archived.push(g);
    else group.finished.push(g);
  }
  return group;
};

// One line saying whether the AI is using the goal, and what to do about it.
export const phaseNote = (phase) => ({
  current: 'The AI is using this goal when it plans.',
  upcoming: 'This goal starts later. The AI will begin using it on its start date.',
  ended: "The target date has passed, so the AI has stopped using this goal. Extend the date to bring it back, or mark it complete or archive it.",
  paused: 'Paused. The AI is not using this goal until you resume it.',
  completed: 'Completed. The AI is not using this goal any more.',
  archived: 'Archived. The AI is not using this goal and it stays out of your way here.',
}[phase] || '');

// The one main action for a goal in this phase, and the rest for the menu. `status` is what it sets.
export const statusActions = (phase) => {
  const complete = { label: 'Mark complete', status: 'completed' };
  const pause = { label: 'Pause', status: 'paused' };
  const archive = { label: 'Archive', status: 'archived' };
  switch (phase) {
    case 'paused': return { primary: { label: 'Resume', status: 'active' }, secondary: [complete, archive] };
    case 'completed': return { primary: { label: 'Reopen', status: 'active' }, secondary: [archive] };
    case 'archived': return { primary: { label: 'Restore', status: 'active' }, secondary: [] };
    case 'ended': return { primary: complete, secondary: [archive] };
    default: return { primary: complete, secondary: [pause, archive] };
  }
};
