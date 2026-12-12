// How a Meta campaign bids, for the draft screen. The wording and the rules mirror the server's (backend services/metaBidding.js); the server checks again and has the last word.

export const STRATEGIES = {
  HIGHEST_VOLUME: { label: 'Highest volume', help: 'Meta gets you as many results as your budget can buy, at the lowest cost it can find. The safe choice.' },
  COST_TARGET: { label: 'Cost target', help: 'Meta gets as many results as it can while keeping the average cost of a result near the amount you set.' },
  BID_CAP: { label: 'Bid cap', help: 'Meta never bids more than the amount you set in any single auction. Set too low, the ads may barely show.' },
  RETURN_TARGET: { label: 'Return target', help: 'Meta looks for purchases worth at least the return you set for every 1 spent. Set too high, the ads may not spend the whole budget.' },
};
export const STRATEGY_ORDER = ['HIGHEST_VOLUME', 'COST_TARGET', 'RETURN_TARGET', 'BID_CAP'];

export const WINDOWS = {
  DEFAULT: { label: "Meta's usual window", help: '7 days after a click and 1 day after seeing the ad.' },
  ONE_DAY_CLICK: { label: '1 day after a click', help: 'Counts only people who bought the day they clicked. Fits quick, low-price purchases.' },
  SEVEN_DAY_CLICK: { label: '7 days after a click', help: 'Counts people who clicked and bought within a week, not people who only saw the ad. Fits considered purchases.' },
  SEVEN_DAY_CLICK_ONE_DAY_VIEW: { label: '7 days after a click, 1 day after a view', help: 'Also counts people who saw the ad, did not click, and bought the next day.' },
};
export const WINDOW_ORDER = ['DEFAULT', 'ONE_DAY_CLICK', 'SEVEN_DAY_CLICK', 'SEVEN_DAY_CLICK_ONE_DAY_VIEW'];

export const LANGUAGES = ['English', 'Hindi', 'Spanish', 'French', 'German', 'Portuguese', 'Italian', 'Arabic', 'Bengali', 'Tamil', 'Telugu', 'Marathi', 'Gujarati', 'Urdu', 'Dutch', 'Turkish', 'Indonesian', 'Japanese', 'Korean', 'Chinese'];
export const MAX_LANGUAGES = 5;

// Campaigns that count results one at a time can take a cost target or bid cap; reach and engagement campaigns have one way to bid.
export const COUNTS_RESULTS = ['OUTCOME_TRAFFIC', 'OUTCOME_LEADS', 'OUTCOME_SALES'];
export const hasConversionGoal = (objective) => objective === 'OUTCOME_SALES' || objective === 'OUTCOME_LEADS';

export const strategiesFor = (objective) => STRATEGY_ORDER.filter((k) => {
  if (k === 'HIGHEST_VOLUME') return true;
  if (k === 'RETURN_TARGET') return objective === 'OUTCOME_SALES';
  return COUNTS_RESULTS.includes(objective);
});

// '' when fine, otherwise what is wrong, in words.
export const checkBidding = ({ strategy, amount, floor, currency }) => {
  if (strategy === 'COST_TARGET' || strategy === 'BID_CAP') {
    const n = Number(amount);
    if (String(amount).trim() === '' || !Number.isFinite(n) || n <= 0) return `Enter the ${strategy === 'COST_TARGET' ? 'cost per result you are aiming for' : 'most you would bid'}${currency ? `, in ${currency}` : ''}.`;
    if (n > 1000000) return 'That amount is too large.';
  }
  if (strategy === 'RETURN_TARGET') {
    const n = Number(floor);
    if (String(floor).trim() === '' || !Number.isFinite(n) || n < 0.1 || n > 100) return 'Enter the return you want, between 0.1 and 100 (2 means every 1 spent should bring back 2).';
  }
  return '';
};

// What the campaign does, in one line.
export const summaryLine = (draft) => {
  const key = STRATEGIES[draft && draft.bidStrategy] ? draft.bidStrategy : 'HIGHEST_VOLUME';
  const money = (n) => `${Number(n)}${draft.currency ? ` ${draft.currency}` : ''}`;
  if (key === 'COST_TARGET') return `Cost target: about ${money(draft.bidAmount)} per result`;
  if (key === 'BID_CAP') return `Bid cap: never more than ${money(draft.bidAmount)} per auction`;
  if (key === 'RETURN_TARGET') return `Return target: at least ${Number(draft.roasFloor)}x what is spent`;
  return 'Highest volume: the most results the budget can buy';
};

export const SOURCE_LABELS = { ai: 'Chosen by the AI', rules: 'Set by the platform', person: 'Set by you' };

// Carousel cards: one link per card, '' = the ad's own link. { problem } for the first card whose link is not usable.
export const checkCardLinks = (texts, checkLink) => {
  for (let i = 0; i < texts.length; i += 1) {
    const { problem } = checkLink(texts[i]);
    if (problem) return { index: i, problem: `Card ${i + 1}: ${problem}` };
  }
  return { index: -1, problem: '' };
};
export const CARD_SOURCE_LABELS = { products: 'matched to your product', person: 'set by you' };
