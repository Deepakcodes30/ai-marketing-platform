// The status of a Google campaign draft AFTER the campaign exists on Google. "Created" is not "ready": a campaign whose conversion goal, AI Max setting or asset
// automation could not be set up is still created (and stays PAUSED), but it must not read as fully approved, because enabling it would optimise toward the wrong
// thing and this platform ultimately controls ad spend. Pure, so the rule is the same everywhere it is used.
//   approved                  everything that was asked for is configured
//   approved_needs_attention  created and PAUSED, but something that changes how it spends is not configured yet
//   failed                    creation itself failed
const APPROVED = 'approved';
const NEEDS_ATTENTION = 'approved_needs_attention';
const APPROVED_STATUSES = [APPROVED, NEEDS_ATTENTION];

const isApprovedStatus = (status) => APPROVED_STATUSES.includes(status);

// What is not configured, each with what it means and how to fix it. A step that was never asked for is never reported.
const attentionFor = (draft) => {
  const items = [];
  const conv = draft.conversionSetup;
  if (conv?.actions?.length && conv.status !== 'configured') {
    items.push({
      key: 'conversion_goal',
      title: 'Conversion goal could not be configured',
      detail: conv.error || 'The chosen conversion goal has not been applied to this campaign.',
      consequence: 'If enabled now, the campaign would optimise toward the account\'s default goals instead of the one you chose.',
      fix: 'retry-conversion-goal',
    });
  }
  const ai = draft.aiMax;
  if (ai?.choice && ai.status !== 'configured') {
    items.push({
      key: 'ai_max',
      title: 'AI Max setting could not be configured',
      detail: ai.error || 'The chosen AI Max setting has not been applied to this campaign.',
      consequence: 'If enabled now, the campaign could behave differently from what you reviewed (broader matching and text customisation).',
      fix: 'retry-ai-max',
    });
  }
  const auto = draft.assetAutomation;
  if (draft.advertisingChannelType === 'PERFORMANCE_MAX' && auto?.choice && auto.status !== 'configured') {
    items.push({
      key: 'asset_automation',
      title: 'Asset automation settings could not be confirmed',
      detail: auto.error || 'Google has not confirmed the asset automation settings you chose.',
      consequence: 'If enabled now, Google may generate or change text, images and videos you did not choose.',
      fix: 'retry-asset-automation',
    });
  }
  return items;
};

// 'approved' or 'approved_needs_attention' for a campaign that exists on Google.
const settledStatus = (draft) => (attentionFor(draft).length ? NEEDS_ATTENTION : APPROVED);

// The words shown with a campaign that needs attention.
const attentionSummary = (draft) => {
  const items = attentionFor(draft);
  if (!items.length) return null;
  return {
    headline: 'Campaign created successfully, but it is not fully set up.',
    paused: 'The campaign remains PAUSED. Do not enable it until this is resolved.',
    items,
  };
};

module.exports = { APPROVED, NEEDS_ATTENTION, APPROVED_STATUSES, isApprovedStatus, attentionFor, settledStatus, attentionSummary };
