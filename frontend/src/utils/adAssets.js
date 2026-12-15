// Why an asset is in a campaign, as plain data so the words can be tested. There is no approval step for using a picture or video in an ad:
// any finished asset can be used, and a person can always swap it. This only turns what the server recorded about the choice into words.

// "why this asset" in a campaign: who chose it and the reasons. -> { who, lines[] } or null when nothing was recorded (an ad made before this existed).
export const selectionNote = (selection) => {
  if (!selection || typeof selection !== 'object') return null;
  if (selection.existingPost) return { who: 'You chose this post', lines: [`An existing ${selection.existingPost === 'instagram' ? 'Instagram' : 'Facebook'} post, used as it is.`] };
  const who = selection.source === 'person' ? 'You chose this' : selection.source === 'automatic' ? 'Chosen automatically' : 'Chosen by the AI';
  const lines = [];
  if (selection.aiReason) lines.push(selection.aiReason);
  (selection.reasons || []).slice(0, 4).forEach((r) => lines.push(r));
  return { who, lines };
};
