// Strips markdown code fences if the model added them despite instructions
// not to, then parses. Returns null on failure rather than throwing, so
// callers decide how to handle a bad response (log it, surface an error,
// skip one item in a batch, etc.) rather than this util deciding for them.
const parseAiJson = (raw) => {
  const cleaned = raw.trim().replace(/^```json\s*/i, '').replace(/```$/, '').trim();
  try {
    return JSON.parse(cleaned);
  } catch {
    return null;
  }
};

module.exports = { parseAiJson };
