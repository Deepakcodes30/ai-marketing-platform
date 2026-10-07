// "Use this audience" is not a recommendation. A recommendation says WHAT, how CONFIDENT, on what EVIDENCE, at what RISK, and WHY:
//   { recommendation, confidence, evidence: [...], risk: { level, reasons }, reason }
// Everything here is computed from real numbers by plain rules. The AI supplies only the reason in words; it never sets confidence or risk, and it is never allowed to
// supply an evidence number. If there is no data, the evidence says so and the confidence drops - nothing is filled in to look convincing.
const LEVELS = ['low', 'medium', 'high'];
const fmt = (n, digits = 0) => Number(n).toLocaleString('en-US', { minimumFractionDigits: digits, maximumFractionDigits: digits });
const levelFromRatio = (score, max) => (max > 0 && score / max >= 0.7 ? 'high' : max > 0 && score / max >= 0.4 ? 'medium' : 'low');
const raise = (level, steps = 1) => LEVELS[Math.min(LEVELS.length - 1, LEVELS.indexOf(level) + steps)];

const MAX_REASON_LENGTH = 500;
const cleanReason = (value) => {
  if (typeof value !== 'string') return null;
  const text = value.replace(/\s+/g, ' ').trim();
  return text ? text.slice(0, MAX_REASON_LENGTH) : null;
};

// ---------------------------------------------------------------- optimizer recommendations

const CONVERSION_TYPES = ['cpa_spike', 'conversion_drop'];
const CLICK_TYPES = ['ctr_drop', 'creative_fatigue'];

// How much real data stands behind a flagged problem. stats = { days, clicks, conversions, avgDailySpend }.
const confidenceForAnomaly = (anomaly, stats) => {
  const s = stats || {};
  const factors = [];
  const add = (key, label, points, max, note) => factors.push({ key, label, points, max, note });
  const days = Number(s.days || 0);
  add('history', 'Days of data', days >= 14 ? 2 : days >= 7 ? 1 : 0, 2, `${days} day${days === 1 ? '' : 's'} of data${days < 7 ? ' (under a week - too little to separate a real change from noise)' : ''}.`);
  if (CONVERSION_TYPES.includes(anomaly.type)) {
    const c = Number(s.conversions || 0);
    add('sample', 'Conversions behind the numbers', c >= 30 ? 2 : c >= 10 ? 1 : 0, 2, `${fmt(c)} conversion${c === 1 ? '' : 's'} recorded${c < 10 ? ' (a small sample; cost per result swings widely on few conversions)' : ''}.`);
  } else if (CLICK_TYPES.includes(anomaly.type) || anomaly.type === 'tracking_problem') {
    const k = Number(s.clicks || 0);
    add('sample', 'Clicks behind the numbers', k >= 500 ? 2 : k >= 100 ? 1 : 0, 2, `${fmt(k)} click${k === 1 ? '' : 's'} recorded${k < 100 ? ' (a small sample)' : ''}.`);
  }
  const size = anomaly.supportingData?.percentChange;
  if (size != null) {
    const magnitude = Math.abs(Number(size));
    add('size', 'Size of the change', magnitude >= 40 ? 2 : magnitude >= 25 ? 1 : 0, 2, `A ${fmt(magnitude)}% change${magnitude < 25 ? ' is within the range ordinary day-to-day variation can produce' : ''}.`);
  } else {
    add('size', 'Severity', anomaly.severity === 'high' ? 2 : anomaly.severity === 'medium' ? 1 : 0, 2, `Rated ${anomaly.severity} severity by the detection rules.`);
  }
  const sig = s.significance;
  if (sig) add('significance', 'Statistical significance', sig.significant ? (sig.p < 0.01 ? 2 : 1) : 0, 2, sig.note);
  const score = factors.reduce((a, f) => a + f.points, 0);
  const max = factors.reduce((a, f) => a + f.max, 0);
  // A big percentage on a handful of events is exactly what noise looks like, so too little history or too small a sample caps confidence at low however large the move.
  const starved = factors.some((f) => (f.key === 'history' || f.key === 'sample' || f.key === 'significance') && f.points === 0);
  return { level: starved ? 'low' : levelFromRatio(score, max), score, max, capped: starved || undefined, basis: 'Computed from the amount of real data behind this signal, not stated by the AI.', factors };
};

// The risk of DOING the action. Acting on thin data is riskier than acting on solid data, so low confidence raises it.
const ACTION_RISK = {
  pause_ad: ['medium', 'Pausing removes a live ad from delivery.'],
  increase_budget: ['medium', 'Spending more only pays off if the current results hold.'],
  decrease_budget: ['low', 'Spending less limits learning but is easy to reverse.'],
  shift_budget: ['medium', 'Moving budget between campaigns resets how each one has been delivering.'],
  refresh_creative: ['low', 'Refreshing creative is easy to reverse.'],
  replace_creative: ['medium', 'A new ad starts from scratch with no history.'],
  investigate_tracking: ['low', 'Checking tracking changes nothing in the campaign.'],
  no_action_needed: ['low', 'Changing nothing carries no new risk.'],
};
const riskForAction = (action, confidenceLevel) => {
  const [base, why] = ACTION_RISK[action] || ['medium', 'The effect of this change is not known in advance.'];
  const reasons = [why];
  let level = base;
  if (confidenceLevel === 'low' && action !== 'no_action_needed' && action !== 'investigate_tracking') {
    level = raise(level);
    reasons.push('The evidence is thin, so the problem may not be real. Acting on it adds risk.');
  }
  return { level, reasons };
};

const evidenceForAnomaly = (anomaly, stats, extra = []) => {
  const s = stats || {};
  const lines = [anomaly.explanation];
  if (s.days != null) lines.push(`${fmt(s.days)} day${s.days === 1 ? '' : 's'} of data · ${fmt(s.clicks || 0)} clicks · ${fmt(s.conversions || 0)} conversions in the monitored period.`);
  if (s.avgDailySpend != null && s.avgDailySpend > 0) lines.push(`Average spend ${fmt(s.avgDailySpend, 2)} per day.`);
  if (s.significance?.note) lines.push(s.significance.note);
  return [...lines, ...extra].filter(Boolean);
};

const buildRecommendationDetail = ({ anomaly, action, stats, reason, extraEvidence = [] }) => {
  const confidence = confidenceForAnomaly(anomaly, stats);
  return {
    action,
    confidence,
    evidence: evidenceForAnomaly(anomaly, stats, extraEvidence),
    risk: riskForAction(action, confidence.level),
    reason: cleanReason(reason),
    reasonSource: 'ai',
  };
};

// ---------------------------------------------------------------- audiences

// Which kind of audience a targeting object describes. Lookalike custom audiences are told apart from retargeting ones by their subtype in the account's audience list.
const classifyAudience = (targeting, subtypeById = {}) => {
  const t = targeting || {};
  if (t.use_lookalike) return 'lookalike';
  const custom = Array.isArray(t.custom_audiences) ? t.custom_audiences : [];
  if (custom.length) return custom.some((a) => String(subtypeById[String(a.id)] || '').toUpperCase() === 'LOOKALIKE') ? 'lookalike' : 'retargeting';
  if (Array.isArray(t.interests) && t.interests.length) return 'interest';
  return 'broad';
};

const KIND_LABELS = { retargeting: 'Retargeting', lookalike: 'Lookalike', interest: 'Interest targeting', broad: 'Broad audience' };

const describeAudience = (targeting, kind) => {
  const t = targeting || {};
  const parts = [];
  (t.custom_audiences || []).forEach((a) => parts.push(a.name));
  if (t.use_lookalike) parts.push(`${t.use_lookalike.ratio || 1}% ${String(t.use_lookalike.sourceType || 'WEBSITE_VISITORS').toLowerCase().replace(/_/g, ' ')} lookalike`);
  if (!parts.length && t.interests?.length) parts.push(t.interests.slice(0, 3).map((i) => i.name).join(', '));
  if (!parts.length) parts.push('Broad audience (location, age and gender only)');
  return { label: parts.join(' + '), kind, kindLabel: KIND_LABELS[kind] };
};

// history = { adSets, ads, spend, revenue, conversions } for this audience kind in THIS account, or null. size = people in the audience, or null when unknown.
const buildAudienceRecommendation = ({ targeting, kind, size = null, history = null, currency = '', why = null, sourceLabel = null, extraEvidence = [] }) => {
  const { label } = describeAudience(targeting, kind);
  const evidence = [];
  const risks = [];
  const factors = [];

  if (kind === 'retargeting') {
    if (size != null) {
      evidence.push(`${fmt(size)} people in this audience (Meta's estimate).`);
      if (size < 1000) risks.push('A very small audience tires out quickly.');
    } else {
      evidence.push('The audience size has not been synced from Meta yet.');
    }
  }
  extraEvidence.forEach((line) => evidence.push(line));
  if (kind === 'lookalike' && targeting?.use_lookalike) {
    evidence.push(`Built from ${String(targeting.use_lookalike.sourceType || 'WEBSITE_VISITORS').toLowerCase().replace(/_/g, ' ')}, ${targeting.use_lookalike.ratio || 1}% of the country's people most like them.${sourceLabel ? ` ${sourceLabel}` : ''}`);
    risks.push('Meta builds a lookalike at approval and skips it if the source has too little history.');
  }
  const spend = Number(history?.spend || 0);
  const conversions = Number(history?.conversions || 0);
  const roas = spend > 0 && history?.revenue != null && Number(history.revenue) > 0 ? Number(history.revenue) / spend : null;
  const cpa = conversions > 0 ? spend / conversions : null;
  if (history && spend > 0) {
    evidence.push(`${KIND_LABELS[kind]} ads in your account: ${fmt(history.ads)} ad${history.ads === 1 ? '' : 's'} across ${fmt(history.adSets)} ad set${history.adSets === 1 ? '' : 's'}, ${currency ? `${fmt(spend, 2)} ${currency}` : fmt(spend, 2)} spent, ${fmt(conversions)} conversion${conversions === 1 ? '' : 's'}.`);
    if (roas != null) evidence.push(`${fmt(roas, 1)}x return on ad spend from similar audiences in your account.`);
    if (cpa != null) evidence.push(`${fmt(cpa, 2)}${currency ? ` ${currency}` : ''} per conversion from similar audiences in your account.`);
    if (roas != null && roas < 1) risks.push(`This audience type returned less than it cost in your account (${fmt(roas, 1)}x).`);
  } else {
    evidence.push(`No past ${KIND_LABELS[kind].toLowerCase()} campaigns in your account, so this audience type is untested here.`);
    risks.push('There is no history in your account to judge how this audience type performs.');
  }

  factors.push({ key: 'history', label: 'History with this audience type', points: conversions >= 30 ? 2 : conversions >= 5 ? 1 : 0, max: 2, note: history && spend > 0 ? `${fmt(conversions)} conversions in your account.` : 'No history.' });
  factors.push({ key: 'size', label: 'Audience size known', points: size != null && size >= 1000 ? 1 : 0, max: 1, note: size != null ? `${fmt(size)} people.` : 'Size unknown.', applicable: kind === 'retargeting' });
  factors.push({ key: 'returns', label: 'Returns measured', points: roas != null ? 1 : 0, max: 1, note: roas != null ? `${fmt(roas, 1)}x ROAS.` : 'No revenue recorded against this audience type.' });
  const counted = factors.filter((f) => f.applicable !== false);
  const score = counted.reduce((a, f) => a + f.points, 0);
  const max = counted.reduce((a, f) => a + f.max, 0);
  const confidence = { level: levelFromRatio(score, max), score, max, basis: 'Computed from the evidence in your own account, not stated by the AI.', factors: counted };

  const level = risks.length === 0 ? 'low' : risks.length === 1 ? 'medium' : 'high';
  const lostMoney = roas != null && roas < 1;
  return {
    recommendation: label,
    kind,
    confidence,
    evidence,
    risk: { level: lostMoney ? 'high' : level, reasons: risks },
    reason: cleanReason(why),
    reasonSource: 'ai',
  };
};

module.exports = { fmt, levelFromRatio, raise, cleanReason, confidenceForAnomaly, riskForAction, evidenceForAnomaly, buildRecommendationDetail, classifyAudience, describeAudience, buildAudienceRecommendation, KIND_LABELS };
