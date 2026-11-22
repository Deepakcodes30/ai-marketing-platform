// Using generated assets in paid ads, as plain data and functions so every rule can be tested.
// The server decides eligibility (src/services/adAssetSelection.service.js). This file only turns its answer into words, a tone and the buttons that make sense.
//
//   passed quality checks ........ ready for ads on its own
//   approved by a person ......... ready for ads (this is how "needs review" and "not checked" assets get in)
//   needs review / not checked ... held back until a person approves it
//   failed quality / rejected .... never used

export const indexStatuses = (list) => {
  const map = {};
  (list || []).forEach((s) => { map[`${s.assetType}:${s.assetId}`] = s; });
  return map;
};
export const statusFor = (map, assetType, assetId) => (map && map[`${assetType}:${assetId}`]) || null;

// -> { label, tone, hint }. `tone` is one of ready | hold | blocked | off, which the component maps to colors.
export const adChip = (status) => {
  if (!status) return null;
  switch (status.code) {
    case 'approved': return { label: 'Approved for ads', tone: 'ready', hint: status.reason };
    case 'passed': return { label: 'Ready for ads', tone: 'ready', hint: status.reason };
    case 'unchecked': return { label: 'Ready for ads (not checked)', tone: 'ready', hint: status.reason };
    case 'needs_review': return { label: 'Needs your approval for ads', tone: 'hold', hint: status.reason };
    case 'unjudged': return { label: 'Needs your approval for ads', tone: 'hold', hint: status.reason };
    case 'needs_approval': return { label: 'Needs your approval for ads', tone: 'hold', hint: status.reason };
    case 'failed': return { label: 'Cannot be used in ads', tone: 'blocked', hint: status.reason };
    case 'rejected': return { label: 'Kept out of ads', tone: 'off', hint: status.reason };
    default: return { label: status.eligible ? 'Ready for ads' : 'Not ready for ads', tone: status.eligible ? 'ready' : 'hold', hint: status.reason };
  }
};

// The buttons to offer: approve (when not already approved and not failed), keep out (when not already out), and undo (when a decision exists).
export const actionsFor = (status) => {
  if (!status) return [];
  const out = [];
  const decided = status.approvalStatus === 'approved' || status.approvalStatus === 'rejected';
  if (status.code !== 'failed' && status.approvalStatus !== 'approved') out.push({ id: 'approved', label: 'Approve for ads' });
  if (status.approvalStatus !== 'rejected') out.push({ id: 'rejected', label: 'Keep out of ads' });
  if (decided) out.push({ id: 'unreviewed', label: 'Undo' });
  return out;
};

// How many of a list of assets still wait for a decision (for a count next to the Library or in a campaign error).
export const waitingCount = (list) => (list || []).filter((s) => s.code === 'needs_review' || s.code === 'unjudged' || s.code === 'needs_approval').length;

// "why this asset" in a campaign: who chose it and the reasons. -> { who, lines[] } or null when nothing was recorded (an ad made before this existed).
export const selectionNote = (selection) => {
  if (!selection || typeof selection !== 'object') return null;
  const who = selection.source === 'person' ? 'You chose this' : selection.source === 'automatic' ? 'Chosen automatically' : 'Chosen by the AI';
  const lines = [];
  if (selection.aiReason) lines.push(selection.aiReason);
  (selection.reasons || []).slice(0, 4).forEach((r) => lines.push(r));
  if (selection.source === 'person' && selection.qualityStatus && selection.qualityStatus !== 'passed' && selection.approvalStatus !== 'approved') {
    lines.push(selection.qualityStatus === 'needs_review' ? 'It was still waiting for review when you chose it.' : 'It had not been quality-checked when you chose it.');
  }
  return { who, lines };
};
