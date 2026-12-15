// The ONE content pipeline for written posts, used by the manual Create Content flow and by batch generation alike, so a post gets the same context pack, the
// same quality rubric, the same improvement policy and the same provenance no matter which door it came through.
//
//   context pack -> first draft -> quality review (claim guard + model judge + improvement) -> quality status + provenance
//
// quality status:  passed        scored acceptable or strong, and no unsupported promise
//                  needs_review  scored below acceptable (or edited since it was checked): a person must read it
//                  unjudged      the judge could not run (off, error, unreadable answer): nothing is claimed about its quality
//                  failed        rejected by the judge, or it promises something the business never said (price, discount, guarantee, deadline, award, ...)
const { Hook, Product, ProductVariant, BrandProfile, Organization, ContentOpportunity } = require('../models');
const env = require('../config/env');
const { buildPack } = require('./contextPack.service');
const { generateCaptions } = require('./captionGeneration.service');
const { judgeAndImprovePost } = require('./qualityJudge/postText');
const { checkClaims } = require('./qualityJudge/claims');
const { RUBRIC_VERSION } = require('./qualityJudge/rubrics');
const qualityStore = require('./qualityJudge/store');
const qualityToken = require('../utils/qualityToken.util');
const contentMemory = require('./contentMemory');
const contentDnaGuidance = require('./contentDna/guidance');

const PIPELINE = 'post_copy.v2';
const STATUSES = ['passed', 'needs_review', 'unjudged', 'failed'];

const statusFor = ({ judged, sheet, claims }) => {
  if (claims && claims.blocked.length) return 'failed';
  if (!judged || !sheet) return 'unjudged';
  if (sheet.verdict === 'reject') return 'failed';
  if (!sheet.passed) return 'needs_review';
  return 'passed';
};

// The status of one caption, given the verdict for the whole post. Only a post that failed is split up: its promise-makers stay failed, the rest need a read.
const statusForCaption = ({ status, rejected, text, facts }) => {
  if (status !== 'failed' || rejected) return status;
  return checkClaims(text || '', facts).blocked.length ? 'failed' : 'needs_review';
};

// A short, plain reason for the person, in the order that matters: a promise that cannot be backed, then what the judge found weakest.
const reasonsFor = ({ status, sheet, claims, reason }) => {
  const out = [];
  if (claims) for (const c of claims.blocked.slice(0, 3)) out.push(c.reason);
  if (status === 'unjudged') out.push(reason === 'disabled' ? 'Quality checking is switched off, so this was not scored.' : 'The quality check could not run, so this was not scored. Read it before posting.');
  if (sheet && status !== 'passed' && !(claims && claims.blocked.length)) {
    for (const k of (sheet.weakest || []).slice(0, 2)) if (sheet.metrics[k] && sheet.metrics[k].score < 8) out.push(`${sheet.metrics[k].label} ${sheet.metrics[k].score}/10${sheet.metrics[k].fix ? `: ${sheet.metrics[k].fix}` : ''}`);
  }
  return out;
};

// Everything needed to answer "what was this built from?" later, without storing the prompt.
const provenanceFor = ({ pack, source, quality, platforms }) => ({
  pipeline: PIPELINE,
  source, // 'manual' | 'batch'
  task: 'social_post',
  selection: { ...pack.selection, platforms: platforms || pack.selection.platforms || null },
  audienceSpecificity: pack.audienceSpecificity,
  sources: pack.sources,
  // the content idea the piece was built on, with the business facts that idea rests on
  opportunity: pack.opportunity ? { id: pack.opportunity.id, angle: String(pack.opportunity.angle || '').slice(0, 300), evidence: (pack.opportunity.evidence || []).slice(0, 4) } : null,
  notes: (pack.notes || []).map((n) => n.code),
  ownWords: String(pack.facts.ownWords || '').slice(0, 600), // the person's own brief: what a later edit may still claim

  quality: { status: quality.status, reasons: (quality.reasons || []).slice(0, 3), judged: quality.judged, reason: quality.reason || null, overall: quality.overall, verdict: quality.verdict, rounds: quality.rounds, rubricVersion: quality.rubricVersion, judgeModel: quality.judgeModel, evaluationId: quality.evaluationId },
  generatedAt: new Date().toISOString(),
});

// draft: { hookText, captions }. Returns { draft, quality, provenance, notes }.
const reviewPost = async ({ organizationId, userId, pack, entry, platforms, draft, memoryText, memory, lockHook = false, source = 'manual', subjectType = 'manual_post', subjectId = null }) => {
  const judged = await judgeAndImprovePost({ organizationId, userId, entry, platforms, draft, memoryText, memory, pack, lockHook });
  const status = statusFor(judged);
  let evaluationId = null;
  if (judged.sheet) {
    const saved = await qualityStore.record({ organizationId, subjectType, subjectId, kind: 'content', sheet: judged.sheet, history: judged.history });
    evaluationId = saved ? saved.id : null;
  }
  const quality = {
    status,
    judged: !!judged.judged,
    reason: judged.judged ? null : judged.reason || 'unavailable',
    overall: judged.sheet ? judged.sheet.overall : null,
    verdict: judged.sheet ? judged.sheet.verdict : null,
    rounds: judged.sheet ? Math.max(0, judged.history.length - 1) : 0,
    reasons: reasonsFor({ status, sheet: judged.sheet, claims: judged.claims, reason: judged.reason }),
    claims: { blocked: judged.claims.blocked.map((c) => ({ type: c.type, text: c.text, where: c.where })), warnings: judged.claims.warnings.map((c) => ({ type: c.type, text: c.text, where: c.where })) },
    rubricVersion: RUBRIC_VERSION,
    judgeModel: judged.judged ? `${env.ai.provider}:${env.ai.model}` : null,
    evaluationId,
  };
  const provenance = provenanceFor({ pack, source, quality, platforms });
  // The verdict above is for the post as a whole (the opening line and every platform's caption together). A caption's own status says what is wrong with THAT caption: it is blocked
  // when it makes a promise nobody backed, or when the reviewer rejected the post; a caption that only sits next to a problem (another platform's caption, the opening line) is not blocked.
  const captionStatuses = judged.draft.captions.map((c) => statusForCaption({ status, rejected: !!(judged.sheet && judged.sheet.verdict === 'reject'), text: c.text, facts: pack.facts }));
  return { draft: judged.draft, quality, provenance, notes: pack.notes || [], captionStatuses };
};

// The manual Create Content step that writes the captions: the same pipeline the batch uses. The hook the person picked is theirs and is never rewritten.
// params: topic, platforms, hookId, pillarName and the typed choices (productId, personaId, pillarId, objective, tone, hookStyle, cta, direction).
const createPostCopy = async ({ organizationId, userId, params }) => {
  const platforms = params.platforms && params.platforms.length ? params.platforms : undefined;
  const pack = await buildPack({ organizationId, task: 'social_post', request: { ...params, platforms } });
  const loaded = await contentMemory.forOrg(organizationId);
  const dna = await contentDnaGuidance.forOrg(organizationId);
  let hookText = params.hookText || null;
  if (!hookText && params.hookId) {
    const hook = await Hook.findOne({ where: { id: params.hookId, organizationId } });
    hookText = hook ? hook.text : null;
  }
  const first = await generateCaptions(organizationId, userId, { ...params, platforms, hookText: hookText || undefined, memoryText: loaded.text, dna, pack });
  const entry = { topic: params.topic, pillar: pack.request.pillarName, cta: pack.request.cta };
  const reviewed = await reviewPost({
    organizationId, userId, pack, entry, platforms: platforms || undefined,
    draft: { hookText, captions: first }, memoryText: loaded.text, memory: loaded.memory,
    lockHook: true, // the person's own hook, or none at all (a carousel's caption): the judge improves the captions, never invents an opening line
    source: 'manual', subjectType: 'manual_post',
  });
  // the idea is spent once copy has been written from it
  if (pack.opportunity && ['suggested', 'approved'].includes(pack.opportunity.status)) await ContentOpportunity.update({ status: 'used' }, { where: { id: pack.opportunity.id, organizationId } }).catch(() => null);
  const captions = reviewed.draft.captions.map((c, i) => ({
    ...c,
    hookId: params.hookId || null,
    qualityToken: qualityToken.sign({ organizationId, text: c.text, hashtags: c.hashtags, status: reviewed.captionStatuses[i], evaluationId: reviewed.quality.evaluationId, provenance: reviewed.provenance }),
  }));
  return { captions, hookText: reviewed.draft.hookText, quality: reviewed.quality, provenance: reviewed.provenance, notes: reviewed.notes };
};

// The facts a later claim check may rest on, rebuilt from what a piece of copy was made from (its provenance): the product it featured, the brand profile, the
// workspace description and the person's own brief.
const claimFactsFor = async (organizationId, provenance) => {
  const productId = provenance && provenance.selection ? provenance.selection.productId : null;
  const [product, brandProfile, organization] = await Promise.all([
    productId ? Product.findOne({ where: { id: productId, organizationId }, include: [{ model: ProductVariant, as: 'variants' }] }) : null,
    BrandProfile.findOne({ where: { organizationId } }),
    Organization.findByPk(organizationId),
  ]);
  return { product, brandProfile, organization, ownWords: (provenance && provenance.ownWords) || '' };
};

// Is a caption that is marked "failed" really blocked, and why, in plain words. It is blocked when
//   - its OWN text makes a promise the business never stated (a price, a discount, a guarantee, a deadline), or
//   - the quality reviewer rejected the post as a whole (its reasons were kept with the post).
// A caption marked failed only because it sat next to a problem (the other platform's caption or the opening line, which older batches stamped on every caption) has nothing wrong with
// it, so it is not blocked. Worked out from the caption's current text, so it stays right after the person edits it. `cache` (a Map) lets a caller checking many captions read the
// business facts once per product instead of once per caption.
const captionBlock = async (organizationId, caption, cache = null) => {
  if (!caption || caption.qualityStatus !== 'failed') return { blocked: false, reasons: [] };
  const provenance = caption.generationProvenance || {};
  const key = String((provenance.selection && provenance.selection.productId) || '');
  let facts = cache && cache.get(key);
  if (!facts) { facts = await claimFactsFor(organizationId, provenance); if (cache) cache.set(key, facts); }
  const claims = checkClaims(caption.text || '', { ...facts, ownWords: provenance.ownWords || '' });
  if (claims.blocked.length) return { blocked: true, reasons: claims.blocked.map((c) => c.reason) };
  const q = provenance.quality || {};
  if (q.verdict === 'reject' && !provenance.editedAfterCheck) {
    const why = (q.reasons || []).filter(Boolean);
    return { blocked: true, reasons: why.length ? why.map((r) => `The quality reviewer rejected this post: ${r}`) : ['The quality reviewer rated this post too weak to post as written.'] };
  }
  return { blocked: false, reasons: [] };
};

// The fields to store on a caption or post when saving text that came back from the browser. A valid token for the SAME text keeps the verdict; the same token
// with edited text keeps the provenance but must be re-read (and is re-checked for unsupported promises); no valid token means the person wrote it.
const squash = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();
// True when `text` is the generated text with nothing but the person's call to action added at the end (the Create form does that for them).
const onlyCtaAdded = (text, generatedText, appendedCta) => {
  const g = squash(generatedText); const c = squash(appendedCta);
  if (!g || !c) return false;
  const t = squash(text);
  return t === g || t === `${g} ${c}`;
};

const stampFromToken = async ({ organizationId, token, text, hashtags, generatedText, appendedCta }) => {
  // The token is for the text the server wrote. When the person only appended their call to action, that is still the text it checked.
  const checked = onlyCtaAdded(text, generatedText, appendedCta) ? generatedText : text;
  const info = qualityToken.verify(token, { organizationId, text: checked, hashtags });
  if (!info) return {};
  if (info.sameText) return { qualityStatus: info.status, qualityEvaluationId: info.evaluationId, generationProvenance: info.provenance };
  const claims = checkClaims(text, await claimFactsFor(organizationId, info.provenance));
  return {
    qualityStatus: claims.blocked.length ? 'failed' : 'needs_review',
    qualityEvaluationId: info.evaluationId,
    generationProvenance: { ...(info.provenance || {}), editedAfterCheck: true },
  };
};

// Re-checks text that a person edited after it was generated: a deterministic claim check only (the judge is not re-run).
const statusAfterEdit = async ({ organizationId, previousStatus, provenance, text }) => {
  if (!previousStatus) return null; // written by a person: no status to maintain
  const claims = checkClaims(text, await claimFactsFor(organizationId, provenance));
  return claims.blocked.length ? 'failed' : 'needs_review';
};

// Saving the same words again (a stray space or line break aside) is not an edit: it must not change what was decided about the text.
const sameWords = (a, b) => squash(a) === squash(b);

module.exports = { captionBlock, onlyCtaAdded, sameWords, statusForCaption, reviewPost, createPostCopy, stampFromToken, statusAfterEdit, claimFactsFor, statusFor, reasonsFor, PIPELINE, STATUSES };
