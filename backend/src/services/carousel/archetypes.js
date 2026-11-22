// Carousel ARCHETYPES: ten different ways a carousel can look and be built, so the platform does not turn out one template a thousand times.
//
// An archetype fixes the things that give a carousel its identity: which layouts it may use, which SIGNATURE layout it must contain (a before/after carousel has
// a split-screen transformation; a data carousel has a real statistic), the typeface, and how it treats visuals (a generated backdrop, or the product photo, or
// bold type on flat colour). The Content Opportunity Engine chooses the archetype for each idea; the story planner then has to build that archetype.
// Pure: no database, no network.

const ARCHETYPES = {
  editorial: {
    label: 'Editorial',
    summary: 'Large photography with elegant typography.',
    when: 'brand and lifestyle stories, premium positioning, product in context',
    guide: 'Let big, quiet visuals carry the story; short refined headlines; room to breathe. Open on a full-bleed photographic frame.',
    layouts: ['photo_full', 'photo_split', 'quote', 'statement', 'cta_card'],
    signature: { layouts: ['photo_full', 'photo_split'], min: 1, needsPhoto: true },
    design: { typography: 'editorial_serif' },
    backdrop: true,
  },
  educational: {
    label: 'Educational',
    summary: 'Diagrams, numbers and structured information.',
    when: 'teaching a concept, explaining how something works, frameworks',
    guide: 'Structure the knowledge: a numbered or connected-steps frame for the framework, plain statements for the ideas. Clear and scannable.',
    layouts: ['statement', 'numbered', 'checklist', 'quote', 'photo_split', 'cta_card'],
    signature: { layouts: ['checklist', 'numbered'], min: 1 },
    design: { typography: 'clean_sans' },
    backdrop: false,
    checklistVariant: 'diagram',
  },
  product_led: {
    label: 'Product-led',
    summary: 'Product photography, benefits and close-ups.',
    when: 'launching or showing a product, explaining what makes it better',
    guide: 'The product is the hero: full-bleed product frames, close-ups that show detail, one benefit per frame.',
    layouts: ['photo_full', 'photo_split', 'closeup', 'statement', 'cta_card'],
    signature: { layouts: ['closeup', 'photo_full', 'photo_split'], min: 2, needsPhoto: true },
    design: { typography: 'bold_sans' },
    backdrop: false,
  },
  comparison: {
    label: 'Comparison',
    summary: 'A/B visual comparison.',
    when: 'this versus that, old way versus new way, choosing between options',
    guide: 'Set two things side by side with a clear verdict. Put the comparison itself on a split frame with labelled sides.',
    layouts: ['split_compare', 'statement', 'photo_split', 'cta_card'],
    signature: { layouts: ['split_compare'], min: 1 },
    design: { typography: 'clean_sans' },
    backdrop: false,
  },
  storytelling: {
    label: 'Storytelling',
    summary: 'Large visuals with a progressive narrative.',
    when: 'a customer or founder journey, a before-and-after of a situation, a scene that unfolds',
    guide: 'A narrative that builds frame by frame; big atmospheric visuals; fewer words per frame; the picture flows from one frame into the next.',
    layouts: ['photo_full', 'statement', 'quote', 'photo_split', 'cta_card'],
    signature: null,
    // without its generated backdrop a story must still not look like an editorial carousel: a soft glow and a warm grade give it its own atmosphere
    design: { typography: 'editorial_serif', backgroundStyle: 'soft_glow', imageTreatment: 'warm_grade' },
    backdrop: true,
  },
  data: {
    label: 'Data',
    summary: 'Statistics, charts and annotations.',
    when: 'a fact or number the business actually has that changes how people think',
    guide: 'Lead with a real number. Use a big-statistic frame (with optional bars) and annotate what it means. Only numbers that appear in the business facts.',
    layouts: ['big_stat', 'statement', 'checklist', 'cta_card'],
    signature: { layouts: ['big_stat'], min: 1 },
    design: { typography: 'clean_sans', graphicLanguage: 'thin_lines' },
    backdrop: false,
  },
  contrarian: {
    label: 'Contrarian',
    summary: 'Bold typography with minimal visuals.',
    when: 'challenging a common belief, myth-busting, a strong opinion',
    guide: 'Say the uncomfortable thing in huge type. Almost no imagery. Short, hard-hitting frames.',
    layouts: ['poster', 'statement', 'cta_card'],
    signature: { layouts: ['poster'], min: 2 },
    design: { typography: 'condensed_impact', graphicLanguage: 'none', backgroundStyle: 'solid' },
    backdrop: false,
  },
  before_after: {
    label: 'Before / After',
    summary: 'A split-screen transformation.',
    when: 'a visible change: a problem solved, a result, an upgrade',
    guide: 'Show the change as a split screen: the old state on one side, the new state on the other. Frame the problem first and the payoff after.',
    layouts: ['before_after', 'statement', 'photo_split', 'cta_card'],
    signature: { layouts: ['before_after'], min: 1 },
    design: { typography: 'bold_sans' },
    backdrop: false,
  },
  list: {
    label: 'List',
    summary: 'Strong numbering with supporting visuals.',
    when: 'tips, reasons, mistakes, steps: anything that is a countable list',
    guide: 'Make the count the structure: big numerals, one item per frame, plus a summary list frame.',
    layouts: ['numbered', 'checklist', 'statement', 'photo_split', 'cta_card'],
    signature: { layouts: ['numbered', 'checklist'], min: 2 },
    design: { typography: 'bold_sans' },
    backdrop: true,
    checklistVariant: 'numerals',
  },
  founder_pov: {
    label: 'Founder POV',
    summary: 'A quote or photo in an editorial layout.',
    when: 'a personal take, a lesson learned, why the brand exists',
    guide: 'First-person and human: pull-quote frames that read like a voice, with editorial pacing.',
    layouts: ['quote', 'photo_full', 'statement', 'photo_split', 'cta_card'],
    signature: { layouts: ['quote'], min: 1 },
    design: { typography: 'editorial_serif', graphicLanguage: 'none' },
    backdrop: true,
  },
};

const ARCHETYPE_KEYS = Object.keys(ARCHETYPES);

// A neutral layout per role, used when a slide's layout is not one the archetype allows.
const ROLE_DEFAULT = { hook: 'photo_full', problem: 'statement', insight: 'statement', solution: 'photo_split', proof: 'quote', step: 'numbered', example: 'photo_split', tip: 'numbered', comparison: 'statement', recap: 'statement', cta: 'cta_card' };

const defaultLayoutFor = (archetypeKey, role) => {
  const a = ARCHETYPES[archetypeKey];
  const wanted = ROLE_DEFAULT[role] || 'statement';
  if (a.layouts.includes(wanted)) return wanted;
  if (role === 'cta') return 'cta_card';
  return a.layouts.includes('statement') ? 'statement' : a.layouts[0];
};

// How the ten archetypes are described to the AI.
const describeAll = () => ARCHETYPE_KEYS.map((k) => `- ${k}: ${ARCHETYPES[k].summary} Use for ${ARCHETYPES[k].when}.`).join('\n');
const describeOne = (k) => {
  const a = ARCHETYPES[k];
  const sig = a.signature ? `It MUST include at least ${a.signature.min} frame${a.signature.min > 1 ? 's' : ''} using ${a.signature.layouts.length > 1 ? 'one of these layouts' : 'the layout'}: ${a.signature.layouts.join(', ')}.` : 'It has no required layout, but it must feel like this archetype.';
  return `${k} - ${a.summary} ${a.guide} Allowed layouts: ${a.layouts.join(', ')}. ${sig}`;
};

// ------------------------------------------------------------------ choosing archetypes for content opportunities

// In order of fit. The AI proposes; these decide what happens when its proposal cannot be used.
const PREFERENCES_BY_CONTENT_TYPE = {
  problem_solution: ['educational', 'product_led', 'before_after', 'contrarian', 'storytelling'],
  myth_busting: ['contrarian', 'comparison', 'data', 'educational'],
  educational: ['educational', 'list', 'data', 'editorial'],
  how_to: ['list', 'educational', 'product_led'],
  social_proof: ['founder_pov', 'storytelling', 'data', 'editorial'],
  product_showcase: ['product_led', 'editorial', 'before_after', 'comparison'],
  comparison: ['comparison', 'before_after', 'data', 'product_led'],
  behind_the_scenes: ['founder_pov', 'storytelling', 'editorial'],
  storytelling: ['storytelling', 'editorial', 'founder_pov'],
  offer_promotion: ['product_led', 'editorial', 'contrarian', 'list'],
};

const normalizeArchetype = (value) => {
  const v = typeof value === 'string' ? value.trim().toLowerCase().replace(/[\s/-]+/g, '_') : '';
  return ARCHETYPES[v] ? v : null;
};

// Gives every candidate an archetype, and keeps the set varied:
//   - an invalid or missing archetype becomes the best fit for the idea's content type
//   - `data` needs real numbers: without any in the business facts it becomes the next best fit
//   - no archetype may take more than half of a batch (rounded up, at least 1), and an archetype that already makes up half or more of the last six
//     opportunities is avoided if there is any alternative
// Returns { archetypes: [...], adjusted: { reason: count } }.
const assignArchetypes = (candidates, { recent = [], hasNumbers = true } = {}) => {
  const adjusted = {};
  const bump = (reason) => { adjusted[reason] = (adjusted[reason] || 0) + 1; };
  const cap = Math.max(1, Math.ceil(candidates.length / 2));
  const lastSix = recent.slice(0, 6);
  const overRecent = (k) => lastSix.length >= 3 && lastSix.filter((r) => r === k).length * 2 >= lastSix.length;
  const taken = {};

  const archetypes = candidates.map((c) => {
    const prefs = PREFERENCES_BY_CONTENT_TYPE[c.contentType] || ['educational', 'editorial'];
    const usable = (k) => (k !== 'data' || hasNumbers) && (taken[k] || 0) < cap;
    let chosen = normalizeArchetype(c.archetype);
    if (!chosen) { bump('archetype_missing_or_invalid'); chosen = prefs[0]; }
    if (chosen === 'data' && !hasNumbers) { bump('data_without_numbers'); chosen = prefs.find((k) => k !== 'data') || 'educational'; }

    const needsMove = (taken[chosen] || 0) >= cap || overRecent(chosen);
    if (needsMove) {
      const alt = [...prefs, ...ARCHETYPE_KEYS].find((k) => k !== chosen && usable(k) && !overRecent(k));
      if (alt) { bump('archetype_rebalanced'); chosen = alt; }
    }
    taken[chosen] = (taken[chosen] || 0) + 1;
    return chosen;
  });
  return { archetypes, adjusted };
};

module.exports = { ARCHETYPES, ARCHETYPE_KEYS, defaultLayoutFor, describeAll, describeOne, PREFERENCES_BY_CONTENT_TYPE, normalizeArchetype, assignArchetypes };
