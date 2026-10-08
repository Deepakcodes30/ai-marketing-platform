// Checks a freshly planned calendar for sameness, inside the plan and against recent content, without asking a model. Returns issues, each with a fixed-sentence note.
const { hookShape, SHAPES, ctaKey, formatKey, topicWords, overlap, openerKey, clean } = require('./shape');

const SAME_TOPIC = 0.6; // share of the shorter topic's words that the other also has
const q = (s) => `"${clean(s, 60)}"`;

const checkPlan = (entries, memory = { items: [] }) => {
  const issues = [];
  const n = entries.length;
  const recent = memory.items || [];

  // the same subject twice
  const seen = recent.map((i) => ({ topic: i.topic, words: topicWords(i.topic), recent: true }));
  entries.forEach((e, idx) => {
    const words = topicWords(e.topic);
    const twin = seen.find((s) => s.words.size >= 2 && overlap(s.words, words) >= SAME_TOPIC);
    if (twin) issues.push({ code: twin.recent ? 'topic_recent' : 'topic_twice', index: idx, note: twin.recent ? `Entry ${idx + 1} (${q(e.topic)}) covers the same subject as recent content (${q(twin.topic)}); choose a different subject.` : `Entry ${idx + 1} (${q(e.topic)}) repeats the subject of ${q(twin.topic)} earlier in this calendar; choose a different subject.` });
    seen.push({ topic: e.topic, words, recent: false });
  });

  // the same call to action
  const planCtas = new Map(); entries.forEach((e) => { const k = ctaKey(e.cta); if (k) planCtas.set(k, [...(planCtas.get(k) || []), e]); });
  const recentCtas = recent.slice(0, 10).map((i) => ctaKey(i.cta));
  for (const [k, list] of planCtas) {
    const inRecent = recentCtas.filter((r) => r === k).length;
    if (list.length >= 3 || (list.length >= 2 && list.length + inRecent >= 4)) issues.push({ code: 'cta_repeated', note: `The call to action ${q(list[0].cta)} is used ${list.length} times${inRecent ? ` and recently ${inRecent} more` : ''}; give most entries a different, specific CTA.` });
  }

  // the same hook structure, or opener
  if (n >= 4) {
    const shapes = new Map(); entries.forEach((e) => { const s = hookShape(e.hook); if (s && s !== 'statement') shapes.set(s, (shapes.get(s) || 0) + 1); });
    for (const [s, c] of shapes) if (c / n > 0.5) issues.push({ code: 'hook_structure', note: `${c} of ${n} hooks are ${SHAPES[s]}; vary the hook structures.` });
  }
  const openers = new Map(); entries.forEach((e) => { const k = openerKey(e.hook); if (k && k.split(' ').length === 3) openers.set(k, (openers.get(k) || 0) + 1); });
  for (const [k, c] of openers) if (c >= 3) issues.push({ code: 'hook_opener', note: `${c} hooks start with ${q(k)}; open them differently.` });

  // the same format
  if (n >= 6) {
    const formats = new Map(); entries.forEach((e) => { const k = formatKey(e.format); if (k) formats.set(k, (formats.get(k) || 0) + 1); });
    for (const [k, c] of formats) if (c / n > 0.7) issues.push({ code: 'format_mix', note: `${c} of ${n} entries are ${q(k)}; mix in other formats where the strategy allows.` });
  }
  return issues;
};

module.exports = { checkPlan, SAME_TOPIC };
