// A task-specific view of the Business Brain. buildContext() is still the ONE place business facts are collected; this narrows them to what one piece of
// content needs, and puts the person's own choices first. A post needs the product and audience chosen for it, the brand voice, the pillar, the current goal
// and the strategy. It does not need every product in the catalogue, every competitor report or every connected-account detail.
//
// Priority order inside the text (highest first): the person's explicit choices for this piece, approved business facts, strategy and goals, then evidence.
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { OBJECTIVES, resolveRequest } = require('./contentRequest');

const TASKS = ['social_post', 'hooks', 'carousel', 'video'];

// Added to every content system prompt. The context begins with the person's own choices; facts the writer may state are only those in it.
const GROUNDING_RULE = `The business context begins with "This request": the person's own choices for this one piece. Follow those first, then the business facts. State product facts, prices, offers, discounts, guarantees, deadlines, awards, statistics, testimonials and delivery promises ONLY when they appear in the context. Never invent them. Where a fact is missing, write without it rather than guessing.`;
const MAX_GOALS = 2;
const clip = (v, n) => { const t = String(v == null ? '' : v).replace(/\s+/g, ' ').trim(); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };
const hasList = (v) => (Array.isArray(v) ? v.filter(Boolean).length > 0 : !!v && typeof v === 'object' ? Object.keys(v).length > 0 : !!v);

// When no product was chosen but the topic names one from the catalogue, that product is the subject. Longest name first, whole words only.
const matchProductInTopic = (products, topic) => {
  const t = ` ${String(topic || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ')} `;
  const named = (products || []).map((p) => ({ p, n: ` ${String(p.name || '').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()} ` })).filter((x) => x.n.trim().length >= 3);
  named.sort((a, b) => b.n.length - a.n.length);
  const hit = named.find((x) => t.includes(x.n));
  return hit ? hit.p : null;
};

// What a chosen product is missing that the copy would need. Not a block: the writer is told not to invent these, and the person is told what to add.
const missingProductFacts = (product) => {
  const out = [];
  if (!product) return out;
  if (!product.description) out.push('description');
  if (!hasList(product.features)) out.push('features');
  if (!hasList(product.benefits)) out.push('benefits');
  if (product.price == null) out.push('price');
  if (!hasList(product.images)) out.push('photos');
  return out;
};

// The idea the person picked from the Content Opportunity Engine. Its evidence was checked against the business context when it was made, but the idea itself is
// the engine's suggestion, so it steers the angle and never counts as a verified fact a claim can rest on.
const opportunityLines = (o) => [
  `- Content idea the person chose (build the piece on this angle):`,
  `    Angle: ${clip(o.angle, 400)}`,
  `    Who it is for: ${clip(o.audience, 200)}`,
  `    Their problem: ${clip(o.painPoint, 300)}`,
  `    The insight: ${clip(o.insight, 300)}`,
  `    Feeling to create: ${o.desiredEmotion}; business goal: ${clip(o.businessObjective, 200)}`,
  ...(Array.isArray(o.evidence) && o.evidence.length ? [`    Business facts it rests on: ${o.evidence.map((e) => clip(e, 160)).join(' | ')}`] : []),
];

const requestBlock = ({ objective, tone, hookStyle, cta, direction, topic }, { product, persona, audienceNote, opportunity }) => {
  const lines = ['This request (the person\'s own choices for this one piece; follow them first, then the business facts below):'];
  if (topic) lines.push(`- Subject: ${clip(topic, 300)}`);
  if (objective) lines.push(`- Goal: ${OBJECTIVES[objective]}`);
  if (product) lines.push(`- Product to feature: ${product.name} (full verified facts below)`);
  else lines.push('- No product is selected for this piece: do not force a product into it unless the subject is about one.');
  if (persona) lines.push(`- Audience: ${persona.name}`);
  if (opportunity) lines.push(...opportunityLines(opportunity));
  if (audienceNote) lines.push(`- ${audienceNote}`);
  if (tone) lines.push(`- Tone: ${tone}`);
  if (hookStyle) lines.push(`- Hook style: ${hookStyle}`);
  if (cta) lines.push(`- Call to action: ${cta}`);
  if (direction) lines.push(`- The person's own creative direction (their words, not a verified business fact): "${clip(direction, 1000)}"`);
  return lines.join('\n');
};

// buildPack({ organizationId, task, request, context }) -> { text, selection, audienceSpecificity, notes, sources, request }
//   request: the typed fields (productId, personaId, pillarId, objective, tone, hookStyle, cta, direction) plus topic / pillarName from older callers
//   context: an already built Business Brain context, to avoid loading it twice
const buildPack = async ({ organizationId, task = 'social_post', request = {}, context }) => {
  if (!TASKS.includes(task)) throw new Error(`Unknown context pack: ${task}`);
  const [resolved, ctx] = await Promise.all([resolveRequest(organizationId, request), context ? Promise.resolve(context) : buildContext(organizationId)]);
  const notes = [];

  // product: the chosen one, else one the topic names, else none
  let product = resolved.product;
  let productSource = product ? 'selected' : null;
  if (!product) {
    const wantedName = request.productName || (resolved.opportunity && resolved.opportunity.productName) || null;
    const named = wantedName ? (ctx.products || []).find((p) => p.name === wantedName) : null;
    const hit = named || matchProductInTopic(ctx.products, resolved.topic);
    if (hit) { product = hit; productSource = named ? 'named' : 'matched_from_topic'; }
  }
  if (product) {
    const missing = missingProductFacts(product);
    if (missing.length) notes.push({ code: 'PRODUCT_FACTS_MISSING', productId: product.id, missing, message: `${product.name} has no ${missing.join(', ')} saved, so the copy stays general about it. Add them under Products for stronger copy.` });
  }

  // audience: the chosen persona, else the primary one, else the most recent (and say the audience is general)
  const personas = ctx.personas || [];
  let persona = resolved.persona;
  let personaSource = persona ? 'selected' : null;
  let audienceSpecificity = 'selected';
  let audienceNote = null;
  if (!persona) {
    persona = personas.find((p) => p.isPrimary) || null;
    if (persona) { personaSource = 'primary'; audienceSpecificity = 'primary'; }
    else if (personas.length) { persona = personas[0]; personaSource = 'most_recent'; audienceSpecificity = 'low'; audienceNote = 'No main audience is set, so the audience details below are the most recent persona and may not fit this piece.'; }
    else { audienceSpecificity = 'low'; audienceNote = 'No customer persona exists yet, so write for the brand\'s general customer without inventing specifics.'; notes.push({ code: 'NO_AUDIENCE', message: 'No customer persona is saved, so the audience is general. Add one under Audiences for sharper copy.' }); }
  }

  // pillar: the chosen one only, else all of them (they are short)
  const pillars = resolved.pillar ? [resolved.pillar] : ctx.contentPillars || [];

  const scoped = {
    ...ctx,
    products: product ? [product] : [],
    personas: persona ? [persona] : [],
    contentPillars: pillars,
    competitors: [], // a post does not need every competitor report
    availability: null, // nor every connected-account detail
    activeGoals: (ctx.activeGoals || []).slice(0, MAX_GOALS),
  };
  const body = formatContextAsText(scoped, {
    emptyProductsText: '\nNo product is part of this piece.',
    productsHeading: '\nProduct for this piece (the only product facts you may state):',
    personasHeading: persona && personaSource === 'selected' ? '\nAudience for this piece (chosen by the person):' : persona && personaSource === 'primary' ? '\nAudience for this piece (the main customer):' : '\nAudience details on file:',
  });
  // the carousel planner shows the idea to the model itself, so it is not repeated in that pack
  const opportunity = resolved.opportunity || null;
  const text = `${requestBlock({ ...resolved }, { product, persona, audienceNote, opportunity: task === 'carousel' ? null : opportunity })}\n\n${body}`;

  return {
    text,
    selection: {
      productId: product ? product.id : null, productSource,
      personaId: persona ? persona.id : null, personaSource,
      pillarId: resolved.pillar ? resolved.pillar.id : null,
      objective: resolved.objective, platforms: request.platforms || null,
      opportunityId: opportunity ? opportunity.id : null,
    },
    audienceSpecificity,
    opportunity: opportunity ? { id: opportunity.id, angle: opportunity.angle, audience: opportunity.audience, evidence: opportunity.evidence || [], status: opportunity.status } : null,
    notes,
    sources: {
      goalIds: scoped.activeGoals.map((g) => g.id),
      strategyId: ctx.latestStrategy ? ctx.latestStrategy.id : null,
      contentStrategyId: ctx.latestContentStrategy ? ctx.latestContentStrategy.id : null,
      brandVoiceId: ctx.brandVoice ? ctx.brandVoice.id : null,
    },
    // the verified facts the guard may match claims against, plus the person's own words (a price they typed in their brief is theirs to claim)
    facts: { product, persona, brandProfile: ctx.brandProfile, organization: ctx.organization, ownWords: [resolved.topic, resolved.cta, resolved.direction, resolved.pillarName].filter(Boolean).join(' ') },
    brandVoice: ctx.brandVoice,
    request: resolved,
  };
};

module.exports = { buildPack, matchProductInTopic, missingProductFacts, TASKS, GROUNDING_RULE };
