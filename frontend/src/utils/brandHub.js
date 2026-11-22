// "Brand & Business" as plain functions (no React, no network). It reads what the app already stores - the brand-setup status (which counts products,
// personas, competitors and says what is set), the brand profile, and the Business Brain versions - and never copies or edits any of it.
// A row whose source has not loaded is "unknown": it is not counted and nothing is claimed about it.

const clean = (s) => String(s == null ? '' : s).trim();
const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
const item = (setup, key) => (Array.isArray(setup) ? setup.find((i) => i && i.key === key) : null) || null;

export const host = (url) => {
  const u = clean(url); if (!u) return '';
  try { return new URL(/^https?:\/\//i.test(u) ? u : `https://${u}`).host.replace(/^www\./, ''); } catch (e) { return u; }
};

// What the brand profile holds for "Brand assets": a logo, colors and fonts, listed by what exists.
export const assetsDetail = (profile) => {
  const p = profile || {};
  const colors = Array.isArray(p.brandColors) ? p.brandColors.filter((c) => clean(typeof c === 'string' ? c : c && (c.hex || c.value))) : [];
  const parts = [];
  if (clean(p.logoUrl)) parts.push('Logo');
  if (colors.length) parts.push(plural(colors.length, 'color', 'colors'));
  if (clean(p.headingFont) || clean(p.bodyFont)) parts.push('Fonts');
  if (clean(p.visualStyle)) parts.push('Visual style');
  return parts;
};

// sources: { setup: [items] | null, profile: object | null | undefined, brain: { latestVersion, hasUnsavedChanges } | null }
// `profile === undefined` means "not loaded"; `null` means "loaded, none saved yet".
export const buildHub = ({ setup, profile, brain }) => {
  const setupKnown = Array.isArray(setup);
  const profileKnown = profile !== undefined;
  const set = (condition, detail) => ({ state: 'set', detail, condition });
  const row = (key, label, href, state, detail, action) => ({ key, label, href, state, detail, action });

  const ROW_KEY = { brandVoice: 'voice', customerLanguage: 'language' };
  const fromSetup = (key, label, href, describeSet, emptyText, addAction) => {
    const it = item(setup, key); const rk = ROW_KEY[key] || key;
    if (!setupKnown || !it) return row(rk, label, href, 'unknown', '', '');
    return it.complete ? row(rk, label, href, 'set', describeSet(it), 'Edit') : row(rk, label, href, 'empty', emptyText, addAction);
  };

  const rows = {
    info: !setupKnown && !profileKnown ? row('info', 'Business information', '/settings?view=brand', 'unknown', '', '')
      : (item(setup, 'brandProfile') ? item(setup, 'brandProfile').complete : !!profile)
        ? row('info', 'Business information', '/settings?view=brand', 'set', clean(profile && profile.name) || 'Name, mission and positioning', 'Edit')
        : row('info', 'Business information', '/settings?view=brand', 'empty', 'Your name, mission and positioning', 'Add'),
    website: !profileKnown ? row('website', 'Website', '/settings?view=brand', 'unknown', '', '')
      : clean(profile && profile.website) ? row('website', 'Website', '/settings?view=brand', 'set', host(profile.website), 'Edit')
        : row('website', 'Website', '/settings?view=brand', 'empty', 'Import your website to fill in your profile', 'Import'),
    products: fromSetup('products', 'Products', '/settings?view=products', (it) => plural(it.count || 0, 'product', 'products'), 'Your real products ground every generated image and video', 'Add'),
    voice: fromSetup('brandVoice', 'Brand voice', '/brand-voice', () => 'Tone, words and writing rules', 'How your brand sounds', 'Set'),
    assets: !profileKnown ? row('assets', 'Brand assets', '/settings?view=brand', 'unknown', '', '')
      : (() => { const a = assetsDetail(profile); return a.length ? row('assets', 'Brand assets', '/settings?view=brand', 'set', a.join(', '), 'Edit') : row('assets', 'Brand assets', '/settings?view=brand', 'empty', 'Logo, colors and fonts', 'Add'); })(),
    personas: fromSetup('personas', 'Personas', '/settings?view=personas', (it) => plural(it.count || 0, 'persona', 'personas'), 'Who you are writing to', 'Add'),
    language: fromSetup('customerLanguage', 'Customer language', '/settings?view=language', () => 'Phrases from real customers', 'Real phrases and objections from customer feedback', 'Add'),
    competitors: fromSetup('competitors', 'Competitors', '/settings?view=competitors', (it) => plural(it.count || 0, 'competitor', 'competitors'), "Who you're up against", 'Add'),
    brain: brain && brain.latestVersion
      ? row('brain', 'Business knowledge', '/settings?view=brain', 'info', `Saved as version ${brain.latestVersion}${brain.hasUnsavedChanges ? ' - your information has changed since' : ''}`, 'Open')
      : brain ? row('brain', 'Business knowledge', '/settings?view=brain', 'info', 'Built automatically from everything above', 'Open')
        : row('brain', 'Business knowledge', '/settings?view=brain', 'unknown', '', ''),
  };

  const groups = [
    { key: 'business', title: 'Your business', rows: [rows.info, rows.website, rows.products] },
    { key: 'brand', title: 'Your brand', rows: [rows.voice, rows.assets] },
    { key: 'audience', title: 'Your audience', rows: [rows.personas, rows.language] },
    { key: 'market', title: 'Your market', rows: [rows.competitors] },
    { key: 'knowledge', title: 'What the AI knows', rows: [rows.brain] },
  ];
  const counted = groups.flatMap((g) => g.rows).filter((r) => r.state === 'set' || r.state === 'empty' || r.state === 'unknown').filter((r) => r.key !== 'brain');
  const known = counted.every((r) => r.state !== 'unknown');
  return { groups, progress: known ? { done: counted.filter((r) => r.state === 'set').length, total: counted.length } : null };
};

export const progressLine = (progress) => {
  if (!progress) return null;
  if (progress.done === progress.total) return 'Everything is set up. The AI uses it all automatically.';
  return `${progress.done} of ${progress.total} set up. The AI uses what is here automatically; the rest makes its writing more specific to you.`;
};
