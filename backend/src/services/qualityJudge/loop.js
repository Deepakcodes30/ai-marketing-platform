// GENERATE -> JUDGE -> pass? -> final, or IMPROVE -> generate again.
// Generic over what is being made: the caller supplies how to judge a draft and how to improve one from the judge's sheet. The best draft seen is kept, so an
// "improvement" that scored worse is never the one that ships. A judge that cannot run ends the loop with the first draft, unjudged.
const { better } = require('./score');

const runQualityLoop = async ({ draft, judge, improve, maxRounds }) => {
  const history = [];
  let current = draft;
  let best = null;
  for (let round = 0; round <= maxRounds; round += 1) {
    const result = await judge(current);
    if (!result || result.status !== 'ok') {
      // nothing to judge with: keep what we have
      return best ? { draft: best.draft, sheet: best.sheet, history, judged: true } : { draft: current, sheet: null, history, judged: false, reason: result && result.reason };
    }
    history.push({ round, overall: result.sheet.overall, verdict: result.sheet.verdict });
    if (better(result.sheet, best && best.sheet)) best = { draft: current, sheet: result.sheet };
    if (result.sheet.passed || round === maxRounds) break;
    let next = null;
    try { next = await improve(current, result.sheet); } catch (err) { next = null; }
    if (!next) break;
    current = next;
  }
  return { draft: best.draft, sheet: best.sheet, history, judged: true };
};

module.exports = { runQualityLoop };
