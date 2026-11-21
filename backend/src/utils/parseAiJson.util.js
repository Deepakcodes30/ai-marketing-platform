// Turns a model's reply into an object or array. Returns null on failure rather than throwing, so callers decide how to handle a bad response (log it,
// surface an error, skip one item in a batch, etc.) rather than this util deciding for them.
//
// Tolerant on purpose, because not every provider can be told to return bare JSON: markdown fences are stripped, and when the JSON has prose around it ("Here is
// the result: {...} Hope that helps") the outermost object or array is cut out and parsed. Only an object or an array counts as a result.
const tryParse = (text) => {
  try {
    const value = JSON.parse(text);
    return value !== null && typeof value === 'object' ? value : null;
  } catch {
    return null;
  }
};

const parseAiJson = (raw) => {
  if (typeof raw !== 'string') return null;
  const cleaned = raw.trim().replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '').trim();
  const direct = tryParse(cleaned);
  if (direct) return direct;

  // prose around the JSON: take from the first opening bracket to the last closing one of the same kind
  const open = cleaned.search(/[{[]/);
  if (open === -1) return null;
  const close = cleaned[open] === '{' ? cleaned.lastIndexOf('}') : cleaned.lastIndexOf(']');
  return close > open ? tryParse(cleaned.slice(open, close + 1)) : null;
};

module.exports = { parseAiJson };
