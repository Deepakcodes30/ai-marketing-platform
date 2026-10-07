// A line-by-line difference between two texts (longest common subsequence), used to show what changed between two Business Brain versions.
// Returns the changes in reading order; unchanged lines are only counted. Very large inputs fall back to a set comparison so a huge Brain can never stall a request.
const MAX_LINES_FOR_EXACT_DIFF = 2500;

const splitLines = (text) => String(text || '').split('\n').map((l) => l.replace(/\s+$/, '')).filter((l) => l.length > 0);

const diffLines = (before, after) => {
  const a = splitLines(before);
  const b = splitLines(after);
  const changes = [];
  let unchanged = 0;

  if (a.length > MAX_LINES_FOR_EXACT_DIFF || b.length > MAX_LINES_FOR_EXACT_DIFF) {
    const aSet = new Set(a);
    const bSet = new Set(b);
    a.forEach((line) => (bSet.has(line) ? (unchanged += 1) : changes.push({ type: 'removed', text: line })));
    b.forEach((line) => { if (!aSet.has(line)) changes.push({ type: 'added', text: line }); });
    return { changes, unchanged, approximate: true };
  }

  // lcs[i][j] = length of the longest common subsequence of a[i..] and b[j..]
  const lcs = Array.from({ length: a.length + 1 }, () => new Uint16Array(b.length + 1));
  for (let i = a.length - 1; i >= 0; i -= 1) {
    for (let j = b.length - 1; j >= 0; j -= 1) {
      lcs[i][j] = a[i] === b[j] ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) { unchanged += 1; i += 1; j += 1; }
    else if (lcs[i + 1][j] >= lcs[i][j + 1]) { changes.push({ type: 'removed', text: a[i] }); i += 1; }
    else { changes.push({ type: 'added', text: b[j] }); j += 1; }
  }
  while (i < a.length) { changes.push({ type: 'removed', text: a[i] }); i += 1; }
  while (j < b.length) { changes.push({ type: 'added', text: b[j] }); j += 1; }
  return { changes, unchanged, approximate: false };
};

module.exports = { diffLines };
