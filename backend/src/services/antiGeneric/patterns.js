// The anti-generic rule table: phrases and shapes that mark copy as "could be about any business, written by anyone".
// Each rule: code, category, severity (high/medium/low), re, scope ('open' = only the start of a line, 'close' = only the end, 'any'), and the fixed instruction handed to the rewriter.
// Rules are deliberately specific phrases, not single words, so ordinary copy is not flagged for using "journey" once.
const WEIGHTS = { high: 3, medium: 1.5, low: 0.5 };
const GENERIC_AT = 3; // summed weight at which copy counts as generic

const NUM = '(?:\\d+|one|two|three|four|five|six|seven|eight|nine|ten|seven|eleven|twelve)';
const THINGS = '(?:ways|tips|reasons|things|secrets|hacks|steps|mistakes|tricks|ideas|signs|benefits|facts|lessons|strategies|questions|myths)';

const R = (code, category, severity, re, note, scope = 'any') => ({ code, category, severity, re, note, scope });

const RULES = [
  // list promises
  R('listicle_opener', 'listicle', 'high', new RegExp(`\\b(?:here (?:are|is)|here's|these are|check out|discover|read on for)\\s+(?:the\\s+)?(?:top\\s+)?${NUM}\\s+(?:\\w+\\s+){0,2}?${THINGS}\\b`, 'i'), 'drop the list promise and open with one specific, surprising detail about this business', 'open'),
  R('listicle_title', 'listicle', 'medium', new RegExp(`^\\s*(?:top\\s+)?${NUM}\\s+(?:\\w+\\s+){0,2}?${THINGS}\\s+(?:to|for|why|you|that|every)\\b`, 'i'), 'replace the numbered-list headline with the single most specific point it would contain', 'open'),
  // curiosity cliches
  R('did_you_know', 'cliche_opener', 'high', /\b(?:did you know|have you ever wondered|ever wondered (?:why|how|what)|what if (?:i|we) told you|imagine (?:a world|if you could)|are you tired of|tired of (?:the same|struggling))\b/i, 'do not open with a rhetorical question; state the interesting thing itself', 'open'),
  R('fast_paced_intro', 'cliche_opener', 'high', /\b(?:in (?:today'?s|this|a) (?:\w+[- ]){0,2}(?:world|age|era|landscape|economy|climate|market)|in the (?:ever[- ]changing|fast[- ]paced|digital) (?:world|age|landscape)|now more than ever|in an? (?:increasingly|ever[- ]\w+) (?:\w+ )?(?:world|landscape))\b/i, 'cut the scene-setting opener; start with the point', 'open'),
  R('stop_scrolling', 'cliche_opener', 'medium', /\b(?:stop scrolling|you won'?t believe|this will change your life|game[- ]?changer|the secret (?:to|of|behind)|what (?:nobody|no one) tells you)\b/i, 'remove the clickbait framing and say what is actually true or new here'),
  // motivation
  R('motivational', 'motivational', 'medium', /\b(?:unlock your (?:full )?potential|take (?:your \w+ )?to the next level|reach new heights|dream big|believe in yourself|never give up|success (?:is a journey|starts with)|the sky(?:'s| is) the limit|make it happen|turn your dreams into|rise and grind|hustle|embrace the (?:journey|change|power)|journey to (?:success|greatness)|your (?:best|dream) life|transform your (?:life|business|world)|elevate your (?:game|brand|business|life)|level up)\b/i, 'replace the motivational line with a concrete result, customer detail or product fact'),
  // calls to action
  R('generic_cta', 'generic_cta', 'medium', /\b(?:click the link in (?:our |my |the )?bio|link in bio|follow (?:us )?for more|like (?:and|&) share|tag (?:a|your) friend|dm us (?:to|for|now)|don'?t miss out|what are you waiting for|contact us today|get in touch today|call us today|visit our website|check us out|learn more today|join us today|act now|limited time only|hurry)\b/i, 'give a specific next step that names what the reader gets (the product, the offer, the date), not a stock call to action', 'close'),
  R('weak_cta', 'generic_cta', 'low', /^\s*(?:learn more|shop now|click here|read more|sign up|get started|find out more|book now|order now)[.!]?\s*$/i, 'make the call to action name the specific thing the reader will get'),
  // AI voice
  R('ai_phrasing', 'ai_phrasing', 'medium', /\b(?:delve(?:s|d)? into|dive (?:deep )?into|deep dive|tapestry|testament to|navigate the (?:complexities|landscape)|ever[- ]evolving|embark on|unleash|unveil(?:ing)? the|realm of|in the realm|it'?s (?:important|worth) (?:to note|noting)|look no further|whether you'?re a? ?\w+ or a? ?\w+|at the end of the day|when it comes to|seamless(?:ly)?|cutting[- ]edge|state[- ]of[- ]the[- ]art|revolutionary|game[- ]chang(?:er|ing)|holistic|synerg(?:y|ies)|robust solution|leverage the power)\b/i, 'rewrite in plain, concrete language a person would actually say'),
  R('ai_structure', 'ai_phrasing', 'low', /(?:\bnot just\b[^.!?]{3,60}\bbut\b)|(?:\bit'?s not (?:just )?(?:about )?[^.!?]{3,50}[,;—-]+\s*it'?s\b)/i, 'avoid the "not just X, but Y" construction; state Y directly'),
  R('emoji_stack', 'ai_phrasing', 'low', /(?:[\u{1F680}\u{2728}\u{1F4A1}\u{1F525}\u{1F31F}\u{1F4AB}]\s*){3,}/u, 'use at most one emoji where it adds something'),
  // vague benefits
  R('vague_benefit', 'vague_benefit', 'medium', /\b(?:take (?:your \w+ )?to the next level|boost your (?:\w+ )?(?:productivity|results|performance|growth|sales|confidence)|achieve (?:your )?(?:goals|success|results)|maximi[sz]e your (?:potential|results|roi)|improve your (?:life|health|business|results)|feel (?:your )?best|look (?:and feel )?(?:your )?best|high[- ]quality|premium quality|top[- ]notch|best[- ]in[- ]class|world[- ]class|second to none|quality you can trust|designed for you|made with love|perfect for (?:everyone|any occasion|every occasion)|for every (?:need|occasion)|something for everyone|all[- ]in[- ]one solution|one[- ]stop[- ](?:shop|solution))\b/i, 'replace the vague benefit with what the customer can do, feel or save, in a measurable or visible way'),
  // unsupported evidence without a number
  R('vague_authority', 'unsupported_claim', 'medium', /\b(?:studies (?:show|have shown|suggest|prove)|research (?:shows|has shown|suggests|proves)|experts (?:say|agree|recommend)|scientists (?:say|agree)|according to (?:experts|studies|research)|surveys? (?:show|found|reveal)|it'?s (?:a )?(?:proven|well[- ]known) (?:fact|that)|everyone knows|most people (?:don'?t|never) (?:know|realize))\b/i, 'remove the unnamed authority, or cite a source that appears in the business facts'),
];

// numbers presented as evidence: a percentage, a multiplier, "9 out of 10", a count of customers
const STAT_RES = [
  /\b\d[\d,]*(?:\.\d+)?\s?(?:%|percent\b)/gi,
  /\b\d+(?:\.\d+)?\s?(?:x|times)\s+(?:more|faster|better|higher|lower|less|as)\b/gi,
  /\b\d+\s+(?:out of|in)\s+\d+\b/gi,
  /\b\d[\d,]*\+?\s+(?:happy |satisfied |loyal )?(?:customers|clients|users|people|brands|businesses|reviews)\b/gi,
];

module.exports = { RULES, STAT_RES, WEIGHTS, GENERIC_AT };
