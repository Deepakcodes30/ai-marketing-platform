// Content ideas (the Content Opportunity Engine's suggestions) as plain data and functions, so every rule can be tested. An idea becomes the starting point of a
// piece in Create content: it fills in what the person would otherwise type, and travels with the request (as `opportunityId`) so the writer builds on its angle.
import { TOPIC_LIMITS } from './createContent';

// What the idea is for, as the goal chips understand it. A starting point only: the person can change it.
const GOAL_BY_CONTENT_TYPE = {
  educational: 'education', how_to: 'education', myth_busting: 'education',
  product_showcase: 'conversion', offer_promotion: 'conversion', problem_solution: 'conversion', comparison: 'conversion',
  social_proof: 'engagement', storytelling: 'engagement', behind_the_scenes: 'community',
};
export const goalForIdea = (idea) => GOAL_BY_CONTENT_TYPE[idea && idea.contentType] || 'awareness';

// The engine's formats are carousel, image, video, story and text. Create makes a post, a carousel or a video; an image or story idea becomes a post.
export const typeForIdea = (idea) => (idea && idea.format === 'carousel' ? 'carousel' : idea && idea.format === 'video' ? 'video' : 'post');

const byName = (list, name) => (name ? (list || []).find((x) => String(x.name || '').toLowerCase() === String(name).toLowerCase()) : null);
const clean = (s) => String(s || '').replace(/\s+/g, ' ').trim();

// -> the patch to apply to the Create form for this idea. Product and pillar are matched by name inside the person's own lists; no match leaves the field empty.
export const ideaToForm = (idea, { products = [], pillars = [], defaultPlatforms = [] } = {}) => {
  const type = typeForIdea(idea);
  const limit = TOPIC_LIMITS[type].max;
  const subject = clean(idea.angle);
  const product = byName(products, idea.productName);
  const pillar = byName(pillars, idea.pillarName);
  return {
    type, goal: goalForIdea(idea),
    promo: subject.length > limit ? `${subject.slice(0, limit - 1).trimEnd()}…` : subject,
    opportunityId: String(idea.id),
    productId: product ? String(product.id) : '',
    pillarId: pillar ? String(pillar.id) : '',
    archetype: type === 'carousel' && idea.archetype ? idea.archetype : '',
    platforms: type === 'post' ? defaultPlatforms : [],
  };
};

// The ideas worth offering: not dismissed and not already used, newest first, a handful.
export const offerable = (ideas = [], n = 5) => (Array.isArray(ideas) ? ideas : []).filter((i) => i && (i.status === 'suggested' || i.status === 'approved')).slice(0, n);

// The ideas the person has said no to: kept (so the engine does not suggest the same idea again) but out of the way.
export const dismissedIdeas = (ideas = []) => (Array.isArray(ideas) ? ideas : []).filter((i) => i && i.status === 'dismissed');
export const DISMISS_NOTE = 'It will not be suggested again. You can bring it back from the dismissed list.';
export const DELETE_NOTE = 'Deleting removes it for good, so a similar idea could be suggested again later.';

export const EMOTION_LABEL = { surprise: 'Surprise', curiosity: 'Curiosity', trust: 'Trust', desire: 'Desire', relief: 'Relief', urgency: 'Urgency', belonging: 'Belonging', confidence: 'Confidence', joy: 'Joy' };
export const FORMAT_LABEL = { carousel: 'Carousel', image: 'Image post', video: 'Video', story: 'Story', text: 'Text post' };

// An idea picked on the Create content page travels to the form for its kind of content in the browser's session storage, and is used once.
const IDEA_KEY = 'createIdea';
export const storeIdea = (idea) => { try { sessionStorage.setItem(IDEA_KEY, JSON.stringify(idea)); } catch (e) { /* storage unavailable: the idea is simply not carried over */ } };
export const takeStoredIdea = (type) => {
  try {
    const raw = sessionStorage.getItem(IDEA_KEY); if (!raw) return null;
    const idea = JSON.parse(raw);
    if (typeForIdea(idea) !== type) return null; // meant for another kind: leave it where it is
    sessionStorage.removeItem(IDEA_KEY); return idea;
  } catch (e) { return null; }
};
