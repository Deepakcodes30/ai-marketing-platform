// The Content Quality Judge's rubrics: what is scored, how much each score counts, and what the overall score means.
// Pure data and two tiny functions; the numbers here are the product decision (change them here, nowhere else).

// Overall score -> verdict.   below 6.5 reject | 6.5 to under 7.5 improve | 7.5 to under 8.5 acceptable | 8.5 and above strong
const THRESHOLDS = { reject: 6.5, improve: 7.5, acceptable: 8.5 };
const VERDICTS = ['reject', 'improve', 'acceptable', 'strong'];
// Stored with every score so a result can be traced to the exact rubric that produced it. Change it whenever the metrics, weights, floors or thresholds change.
const RUBRIC_VERSION = 'content-2026.11';

const verdictFor = (overall) => (overall < THRESHOLDS.reject ? 'reject' : overall < THRESHOLDS.improve ? 'improve' : overall < THRESHOLDS.acceptable ? 'acceptable' : 'strong');
const passes = (verdict) => verdict === 'acceptable' || verdict === 'strong';

// `anchors` is what the judge is told a low, middle and high score look like, so scores mean the same thing from one call to the next.
const CONTENT_METRICS = {
  hook_strength: { label: 'Hook strength', weight: 1.5, anchors: '3 = generic opener anyone could write; 6 = clear but expected; 9 = stops the scroll with a specific tension, claim or image' },
  specificity: { label: 'Specificity', weight: 1.25, anchors: '3 = vague claims and filler; 6 = some concrete details; 9 = concrete, checkable details drawn from this business' },
  originality: { label: 'Originality', weight: 1, anchors: '3 = stock marketing phrases; 6 = familiar angle with some freshness; 9 = a distinctive angle or phrasing this audience has not seen a hundred times' },
  audience_relevance: { label: 'Audience relevance', weight: 1.25, anchors: '3 = could be for anyone; 6 = right topic, generic voice; 9 = speaks to this audience\'s real situation and language' },
  value: { label: 'Value', weight: 1.25, anchors: '3 = nothing the reader gains; 6 = mildly useful or entertaining; 9 = a clear insight, tip, proof or reason to care the reader keeps' },
  brand_alignment: { label: 'Brand alignment', weight: 1, anchors: '3 = off-brand tone or uses avoided words; 6 = neutral, not clearly the brand; 9 = unmistakably this brand\'s voice and rules' },
  storytelling: { label: 'Storytelling', weight: 0.75, anchors: '3 = a list of statements; 6 = some flow from opening to close; 9 = a clear arc with tension and payoff' },
  cta: { label: 'CTA', weight: 0.75, anchors: '3 = missing or unclear; 6 = present but generic; 9 = one clear, low-friction next step that fits the content' },
};

const CREATIVE_METRICS = {
  visual_quality: { label: 'Visual quality', weight: 1.25, source: 'model', anchors: '3 = blurry, noisy or amateur; 6 = clean but ordinary; 9 = sharp, professional, polished' },
  composition: { label: 'Composition', weight: 1, source: 'model', anchors: '3 = cluttered or unbalanced; 6 = acceptable layout; 9 = clear focal point, balance, room to breathe' },
  brand_consistency: { label: 'Brand consistency', weight: 1, source: 'model', anchors: '3 = clashes with the brand colours and style; 6 = neutral; 9 = clearly on-brand in colour, mood and style' },
  readability: { label: 'Readability', weight: 1.25, source: 'measured', anchors: 'measured: text contrast, fit and how calm the text area is' },
  mobile_suitability: { label: 'Mobile suitability', weight: 1, source: 'measured', anchors: 'measured: text size relative to the frame, length, nothing cut off' },
  product_accuracy: { label: 'Product accuracy', weight: 1.5, source: 'model', anchors: '3 = a different or unrecognisable product; 6 = recognisable but details off; 9 = faithful to the real product photo' },
  visual_differentiation: { label: 'Visual differentiation', weight: 0.75, source: 'measured', anchors: 'measured: how different it looks from the latest creatives of this business' },
  carousel_continuity: { label: 'Carousel continuity', weight: 1, source: 'measured', anchors: 'measured: how much of the swipe is visually continuous' },
};

// Whatever the average says, these cannot be hidden by other strengths.
const FLOORS = {
  // any applicable metric below this means the piece cannot be better than "improve"
  weakMetric: 4,
  // a product that is not the real product is a reject on its own
  productAccuracyReject: 5,
};

module.exports = { RUBRIC_VERSION, THRESHOLDS, VERDICTS, verdictFor, passes, CONTENT_METRICS, CREATIVE_METRICS, FLOORS };
