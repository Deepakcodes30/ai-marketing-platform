// The editable "Generated content" parts, as plain functions (no React, no network). The generators already exist (hooks, captions, scripts, carousels);
// this file only reshapes what they return into labelled parts, applies the person's edits, and builds the payloads that save them.

const clean = (s) => String(s == null ? '' : s);
const cut = (s, max) => clean(s).slice(0, max);

// ----------------------------------------------------------------------------- hooks
// Generated hooks: [{ type, text }]. Anything without text is dropped; the type falls back to "curiosity" (a valid hook type) so a save is never rejected for it.
export const hookOptions = (hooks) => (Array.isArray(hooks) ? hooks : [])
  .filter((h) => h && clean(h.text).trim())
  .map((h) => ({ type: clean(h.type).trim() || 'curiosity', text: clean(h.text).trim(), repeatsRecent: !!h.repeatsRecent, unsupportedClaims: Array.isArray(h.unsupportedClaims) ? h.unsupportedClaims.filter((c) => c && c.text) : [] }));

// What is saved to the hook library when the person picks (and maybe edits) one. The generators then read it by id, so the edited wording is what is used.
export const hookToSave = (option, text, { topic, pillarName }) => ({ hookType: option.type, text: cut(clean(text).trim() || option.text, 500), topic: cut(topic, 200) || undefined, pillarName: clean(pillarName).trim() || undefined });

// ----------------------------------------------------------------------------- captions
// The CTA is part of the caption when posted. Appended on its own line unless the caption already says it.
export const captionWithCta = (text, cta) => {
  const t = clean(text).trim(); const c = clean(cta).trim();
  if (!c) return t;
  if (t.toLowerCase().includes(c.toLowerCase())) return t;
  return t ? `${t}\n\n${c}` : c;
};

// ----------------------------------------------------------------------------- scripts (video)
// A generated script: { hook, scenes: [{ visual, voiceover, duration }], cta, estimatedLength }.
export const scriptParts = (script) => {
  const s = script || {};
  return {
    hook: clean(s.hook),
    scenes: (Array.isArray(s.scenes) ? s.scenes : []).map((x) => ({ visual: clean(x && x.visual), voiceover: clean(x && x.voiceover), duration: clean(x && x.duration) })),
    cta: clean(s.cta),
    estimatedLength: clean(s.estimatedLength),
  };
};

export const editScene = (scenes, index, patch) => scenes.map((s, i) => (i === index ? { ...s, ...patch } : s));
export const removeScene = (scenes, index) => scenes.filter((_, i) => i !== index);

// The payload that saves an edited script (its fields have the server's own limits), so a video can be made from exactly what the person approved.
export const scriptToSave = (parts, { scriptType, topic, pillarName, opportunityId }) => ({
  scriptType,
  ...(Number.isInteger(opportunityId) && opportunityId > 0 ? { opportunityId } : {}),
  topic: cut(topic, 200) || undefined,
  hook: cut(parts.hook, 500),
  scenes: parts.scenes.slice(0, 20).map((s) => ({ visual: cut(s.visual, 500), voiceover: cut(s.voiceover, 500), duration: cut(s.duration, 50) })),
  cta: cut(parts.cta, 200),
  estimatedLength: cut(parts.estimatedLength, 50) || undefined,
  pillarName: clean(pillarName).trim() || undefined,
});

// Editing a script that is already saved. The parts are the same as for a new one, plus its topic; the payload has the server's limits, and a part may be cleared.
export const scriptEditParts = (script) => ({ ...scriptParts(script), topic: clean(script && script.topic) });
export const scriptUpdate = (parts) => ({
  topic: cut(parts.topic, 200),
  hook: cut(parts.hook, 500),
  scenes: (parts.scenes || []).slice(0, 20).map((s) => ({ visual: cut(s.visual, 500), voiceover: cut(s.voiceover, 500), duration: cut(s.duration, 50) })),
  cta: cut(parts.cta, 200),
  estimatedLength: cut(parts.estimatedLength, 50),
});
// Saving is offered only when something changed.
export const scriptEdited = (script, parts) => JSON.stringify(scriptUpdate(parts)) !== JSON.stringify(scriptUpdate(scriptEditParts(script)));
export const MAX_SCENES = 20;
export const addScene = (scenes) => (scenes.length >= MAX_SCENES ? scenes : [...scenes, { visual: '', voiceover: '', duration: '' }]);

// A script needs something to say: at least a hook or one scene with a spoken line or a visual.
export const scriptReady = (parts) => !!(clean(parts.hook).trim() || parts.scenes.some((s) => clean(s.visual).trim() || clean(s.voiceover).trim()));

// ----------------------------------------------------------------------------- carousels
// A finished carousel (the cover is the hook, the last slide is the call to action). Its slides are drawn images, so these parts are shown, not edited.
export const carouselParts = (carousel) => {
  const c = carousel || {};
  const slides = (Array.isArray(c.slides) ? c.slides : []).map((s, i) => ({ n: i + 2, role: clean(s && s.role), headline: clean(s && (s.heading || s.headline)), body: clean(s && s.body), isCta: !!(s && s.isCta) }));
  // every finished frame in order: the cover, the slides, the closing call to action (the designed pictures the person will post)
  const frames = [c.coverImageUrl, ...(Array.isArray(c.slides) ? c.slides : []).map((s) => s && s.imageUrl)].filter((u) => typeof u === 'string' && u);
  return { id: c.id || null, hook: clean(c.coverHeadline), hookSubtext: clean(c.coverSubtext), slides: slides.filter((s) => !s.isCta), cta: clean(c.cta), warnings: Array.isArray(c.plan && c.plan.warnings) ? c.plan.warnings : [], images: frames, failed: c.status === 'failed', errorMessage: clean(c.errorMessage) };
};
