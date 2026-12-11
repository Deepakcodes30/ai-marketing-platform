// What an action will cost, shown BEFORE the person spends. Prices come from the server (GET credits/prices); this only adds them up and words them.
// Nothing is shown unless this business is actually being charged (credits switched on and enforced): in measuring-only or off mode nobody pays, so a price would mislead.

export const isCharging = (credits) => !!credits && credits.enabled === true && credits.mode === 'enforce';

// prices: [{ action, label, credits }] -> { action: credits }
export const priceMap = (prices) => {
  const map = {};
  (Array.isArray(prices) ? prices : []).forEach((p) => { if (p && p.action && Number.isFinite(p.credits)) map[p.action] = p.credits; });
  return map;
};

// steps: [{ action, units? }] -> { total, parts: [{ action, label, units, each, credits }] }, or null while the prices are not known.
// An action with no price is free (the server charges nothing for it), so it adds nothing.
export const costOf = (prices, steps) => {
  if (!Array.isArray(prices)) return null;
  const labels = {}; (prices || []).forEach((p) => { if (p && p.action) labels[p.action] = p.label; });
  const map = priceMap(prices);
  const parts = (steps || []).filter(Boolean).map((s) => {
    const units = Math.max(1, Math.floor(Number(s.units) || 1));
    const each = Number.isFinite(map[s.action]) ? map[s.action] : 0;
    return { action: s.action, label: s.label || labels[s.action] || s.action, units, each, credits: each * units };
  }).filter((p) => p.credits > 0);
  return { total: parts.reduce((n, p) => n + p.credits, 0), parts };
};

const plural = (n) => `${n} credit${n === 1 ? '' : 's'}`;

// 'Uses 8 credits' (or '' when it costs nothing / is not known). `balance`, when known and too low, adds what is missing.
export const costText = (cost, balance = null) => {
  if (!cost || !(cost.total > 0)) return '';
  const base = `Uses ${plural(cost.total)}`;
  return Number.isFinite(balance) && balance < cost.total ? `${base}. You have ${balance}.` : base;
};

export const isShort = (cost, balance) => !!cost && cost.total > 0 && Number.isFinite(balance) && balance < cost.total;

// "hooks 1, caption 1, finished image 8" for a piece of work that takes several steps.
export const breakdownText = (cost) => (!cost || cost.parts.length < 2 ? '' : cost.parts.map((p) => `${p.label.toLowerCase()} ${p.credits}`).join(', '));

// What a piece of Create content will cost in all, step by step. `engine` is what requestFor chose; `imageMode` is postImagePlan's mode.
export const createSteps = ({ engine, imageMode }) => {
  if (engine === 'captions') return [{ action: 'caption_generate', label: 'Caption' }];
  if (engine === 'hooks') {
    const steps = [{ action: 'hook_generate', label: 'Hooks' }, { action: 'caption_generate', label: 'Caption' }];
    if (imageMode === 'reference' || imageMode === 'product') steps.push({ action: 'creative_generate', label: 'Finished image' });
    return steps;
  }
  if (engine === 'carousels') return [{ action: 'carousel_generate', label: 'Carousel' }, { action: 'caption_generate', label: 'Caption' }];
  if (engine === 'scripts') return [{ action: 'script_generate', label: 'Script' }, { action: 'video_generate', label: 'Video' }];
  return [];
};
