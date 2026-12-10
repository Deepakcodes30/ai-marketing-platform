// The simple brand-voice screen as plain functions (no React, no network). The server still stores the voice in its original fields, so every voice written before this
// screen existed keeps working: the screen only changes what is shown up front. "Never say" used to be two lists (words, and rules); the person sees one, and the
// split below puts each item back where it came from, so nothing is lost or moved without being edited.

export const TONES = ['Friendly', 'Professional', 'Playful', 'Bold', 'Luxury', 'Expert', 'Warm', 'Witty', 'Inspiring', 'Direct', 'Calm', 'Youthful'];
export const MAX_TONES = 3;
export const NEVER_MAX = 30;
export const SAMPLES_MAX = 6000;

const clean = (s) => String(s == null ? '' : s).trim();
const list = (v) => (Array.isArray(v) ? v.map(clean).filter(Boolean) : []);
const key = (s) => clean(s).toLowerCase();
const dedupe = (items) => { const seen = new Set(); return items.filter((i) => { const k = key(i); if (!k || seen.has(k)) return false; seen.add(k); return true; }); };

// 'none' (no voice yet), 'draft' (the platform wrote it and the owner has not approved it) or 'approved'.
export const voiceState = (profile) => (!profile ? 'none' : profile.status === 'draft' ? 'draft' : 'approved');

// Picking a tone: tap again to remove; a fourth is ignored (the limit is shown, not hidden).
export const toggleTone = (selected, tone) => {
  const cur = list(selected);
  if (cur.includes(tone)) return cur.filter((t) => t !== tone);
  return cur.length >= MAX_TONES ? cur : [...cur, tone];
};

// One "Never say" list from the two the server keeps.
export const neverList = (profile) => dedupe([...list(profile && profile.wordsToAvoid), ...list(profile && profile.neverRules)]);

// Back into the two lists: anything that was a rule stays a rule, everything else (including what the person just typed) is a word to avoid.
export const splitNever = (merged, original) => {
  const rules = new Set(list(original && original.neverRules).map(key));
  const all = dedupe(list(merged));
  return { neverRules: all.filter((i) => rules.has(key(i))), wordsToAvoid: all.filter((i) => !rules.has(key(i))) };
};

export const formFromProfile = (profile) => ({
  tones: list(profile && profile.tones).filter((t) => TONES.includes(t)),
  never: neverList(profile),
  voiceSamples: (profile && profile.voiceSamples) || '',
  wordsToUse: list(profile && profile.wordsToUse),
  sentenceStyle: (profile && profile.sentenceStyle) || '',
  emotionalTone: (profile && profile.emotionalTone) || '',
  formattingRules: list(profile && profile.formattingRules),
  alwaysRules: list(profile && profile.alwaysRules),
});

// What "Save changes" / "Looks good" sends. Saving is approving: whatever the person sees is now their voice.
export const saveBody = (form, original) => ({
  tones: list(form.tones).filter((t) => TONES.includes(t)).slice(0, MAX_TONES),
  ...splitNever(form.never, original),
  voiceSamples: clean(form.voiceSamples).slice(0, SAMPLES_MAX),
  wordsToUse: list(form.wordsToUse),
  sentenceStyle: clean(form.sentenceStyle),
  emotionalTone: clean(form.emotionalTone),
  formattingRules: list(form.formattingRules),
  alwaysRules: list(form.alwaysRules),
  status: 'approved',
});

export const samplesReady = (text) => clean(text).length >= 20;
