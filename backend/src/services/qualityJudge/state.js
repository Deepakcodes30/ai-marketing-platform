// The one place a quality state is decided. Only a COMPLETED vision review can ever give 'passed'; a person's approval never changes the state.
const STATES = ['passed', 'needs_review', 'unjudged', 'failed'];
const BLOCKING = ['product_not_visible', 'product_differs', 'text_in_image', 'distorted'];

const classify = ({ quality, productExpected = false, hasReference = false } = {}) => {
  const review = quality?.review;
  if (!review || review.status !== 'ok') return { state: 'unjudged', reasons: [review?.status === 'disabled' ? 'review_off' : review ? 'review_unavailable' : 'never_reviewed'] };
  const issues = review.issues || [];
  const judge = quality.judge;
  const blocking = issues.filter((i) => BLOCKING.includes(i));
  if (blocking.length || review.score <= 2 || judge?.verdict === 'reject') {
    return { state: 'failed', reasons: blocking.length ? blocking : [judge?.verdict === 'reject' ? 'judge_rejected' : 'low_score'] };
  }
  const reasons = [...issues];
  if (!(review.score >= 4)) reasons.push('middling_score');
  if (quality.passed === false) reasons.push(...(quality.issues || []));
  if (judge && (judge.passed === false || judge.verdict === 'improve')) reasons.push('judge_weak');
  if (productExpected && !hasReference) reasons.push('no_product_reference');
  return reasons.length ? { state: 'needs_review', reasons: [...new Set(reasons)] } : { state: 'passed', reasons: [] };
};

module.exports = { STATES, BLOCKING, classify };
