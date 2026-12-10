// The tones a person can pick for their brand voice (up to three). One short list, so the choice takes seconds. The screen shows the same list (frontend/src/utils/brandVoice.js).
const TONES = ['Friendly', 'Professional', 'Playful', 'Bold', 'Luxury', 'Expert', 'Warm', 'Witty', 'Inspiring', 'Direct', 'Calm', 'Youthful'];
const MAX_TONES = 3;

// Keeps only real tones, in the order given, once each, at most three. Anything else (an AI's own word, a typo) is dropped rather than guessed at.
const cleanTones = (list) => {
  const out = [];
  for (const raw of Array.isArray(list) ? list : []) {
    const found = TONES.find((t) => t.toLowerCase() === String(raw || '').trim().toLowerCase());
    if (found && !out.includes(found)) out.push(found);
    if (out.length === MAX_TONES) break;
  }
  return out;
};

module.exports = { TONES, MAX_TONES, cleanTones };
