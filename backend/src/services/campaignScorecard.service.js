// The campaign review: an explainable scorecard for a whole proposed campaign, before anyone approves it.
//
// Technical validity means the ad platform will accept a campaign. It does not mean the campaign makes sense. This checks the draft across the areas below, in plain code, and
// returns items with a level:
//   block ... approval is refused until it is fixed (the same problems approval would hit, found earlier, plus things that cannot work)
//   warn .... worth a look; does not stop approval
//   pass .... checked and fine
//   info .... not something to fix: a limit of this review, or context ("this was not checked here")
//
// It never predicts ROAS, sales or any result. Where something cannot be checked (the landing page's content, Meta's minimum budget) it says so instead of passing it.
const { normText } = require('./planFreshness.service');
const { checkClaims } = require('./qualityJudge/claims');
const { assertMembership } = require('./organizationAccess.service');
const AppError = require('../errors/AppError');
const { Organization, BrandProfile, Product, ProductVariant, MetaAdAccount } = require('../models');
const brainVersions = require('./businessBrainVersion.service');
const adAssets = require('./adAssetSelection.service');
const aiProvider = require('./ai');
const schemas = require('./ai/schemas');
const { buildContext, formatContextAsText } = require('./businessBrain.service');
const { parseAiJson } = require('../utils/parseAiJson.util');
const aiLog = require('../utils/aiLog.util');
const trackingSites = require('./trackingSites.service');
const pageCheck = require('./pageCheck.service');
const businessWebsite = require('./businessWebsite.service');
const metaBidding = require('./metaBidding');
const { registrableDomain, isOnKnownSite, sameSite } = require('../utils/siteMatch.util');

const AREAS = [
  ['plan', 'Plan and business context'],
  ['goal', 'Goal fit'],
  ['audience', 'Audience and targeting'],
  ['conversion', 'Conversion readiness and tracking'],
  ['budget', 'Budget'],
  ['landing', 'Landing page'],
  ['keywords', 'Keywords and search intent'],
  ['creative', 'Creative and asset match'],
  ['copy', 'Ad copy'],
  ['policy', 'Policy risk'],
  ['learning', 'Learning volume'],
];
const AREA_LABEL = Object.fromEntries(AREAS);
const RANK = { block: 3, warn: 2, info: 1, pass: 0 };

const makeItems = () => {
  const items = [];
  const add = (level, area, title, detail = null, fix = null) => items.push({ id: `${area}-${items.length + 1}`, area, level, title, detail, fix });
  return { items, block: (...a) => add('block', ...a), warn: (...a) => add('warn', ...a), pass: (...a) => add('pass', ...a), info: (...a) => add('info', ...a) };
};

const finish = (platform, draftId, items, now) => {
  const counts = { block: 0, warn: 0, pass: 0, info: 0 };
  items.forEach((i) => { counts[i.level] += 1; });
  const areas = AREAS.map(([key, label]) => {
    const own = items.filter((i) => i.area === key);
    if (!own.length) return null;
    return { key, label, level: own.reduce((w, i) => (RANK[i.level] > RANK[w] ? i.level : w), 'pass'), count: own.length };
  }).filter(Boolean);
  const verdict = counts.block ? 'blocked' : counts.warn ? 'ready_with_warnings' : 'ready';
  return {
    platform, draftId, generatedAt: now.toISOString(), verdict, counts, areas, items,
    // said plainly on every review: this is a check of the plan, not a forecast
    note: 'This review checks the campaign against your goal, account and the platform\'s rules. It does not predict sales, leads or ROAS.',
  };
};

// ---- goal fit (a heuristic on the person's own words; always a warning, never a block) ------------------------------------------------------------------------------
const SALES_WORDS = /\b(sale|sales|sell|buy|purchase|order|orders|revenue|checkout|discount|promo|coupon)\b/i;
const LEAD_WORDS = /\b(lead|leads|enquir\w+|inquir\w+|book|booking|appointment|sign ?up|register|subscribe|trial|quote|contact)\b/i;
const AWARENESS_WORDS = /\b(awareness|brand|reach|introduce|visibility|known|recogni\w+)\b/i;
const goalFit = (goal, objective) => {
  if (!goal) return { level: 'info', title: 'The goal was not recorded for this draft.', detail: 'Drafts made before this review existed do not keep the goal, so it cannot be compared with the campaign.' };
  if (SALES_WORDS.test(goal) && ['OUTCOME_AWARENESS', 'OUTCOME_ENGAGEMENT'].includes(objective)) {
    return { level: 'warn', title: 'Your goal is about sales, but this campaign is not set up to get them.', detail: `The goal mentions selling, and the objective is ${objective.replace('OUTCOME_', '').toLowerCase()}, which optimises for attention rather than purchases.`, fix: 'Reject this draft and generate again, or make a new plan with a Sales objective.' };
  }
  if (LEAD_WORDS.test(goal) && !SALES_WORDS.test(goal) && ['OUTCOME_AWARENESS', 'OUTCOME_ENGAGEMENT', 'OUTCOME_TRAFFIC'].includes(objective)) {
    return { level: 'warn', title: 'Your goal is about enquiries or sign-ups, but this campaign is set up for visits or attention.', detail: `A Leads objective optimises for people who act. The objective here is ${objective.replace('OUTCOME_', '').toLowerCase()}.`, fix: 'Consider a Leads objective.' };
  }
  if (AWARENESS_WORDS.test(goal) && !SALES_WORDS.test(goal) && !LEAD_WORDS.test(goal) && ['OUTCOME_SALES', 'OUTCOME_LEADS'].includes(objective)) {
    return { level: 'warn', title: 'Your goal is about being known, but this campaign is set up to convert.', detail: 'A conversion objective spends on people likely to act, not on reaching the most people.', fix: 'Consider an Awareness or Traffic objective.' };
  }
  return { level: 'pass', title: `The objective (${objective.replace('OUTCOME_', '').toLowerCase()}) fits what you asked for.` };
};

// ---- policy words (a heuristic: "may be reviewed", never a verdict) -------------------------------------------------------------------------------------------
const CATEGORY_HINTS = [
  { category: 'HOUSING', label: 'housing', re: /\b(apartment|flat for rent|real estate|mortgage|landlord|property for sale|housing)\b/i },
  { category: 'EMPLOYMENT', label: 'jobs', re: /\b(hiring|job opening|vacanc\w+|we are recruiting|apply now for the role|careers?)\b/i },
  { category: 'CREDIT', label: 'credit', re: /\b(loan|credit card|credit score|emi|mortgage)\b/i },
  { category: 'ISSUES_ELECTIONS_POLITICS', label: 'social issues, elections or politics', re: /\b(election|vote for|candidate|political party|ballot)\b/i },
];
const RISKY_CLAIMS = /\b(guaranteed results?|100% guaranteed|miracle|cure[sd]?|before and after|lose \d+\s?(?:kg|kgs|lbs|pounds) in|get rich|risk[- ]free|instant(?:ly)? results?)\b/i;

const NEEDS_PIXEL = ['OUTCOME_SALES', 'OUTCOME_LEADS'];
const dayMs = 24 * 60 * 60 * 1000;
const asArray = (v) => (Array.isArray(v) ? v : []);
const json = (v) => JSON.stringify(v || {});

// ---- is the tracking where the ads send people? ---------------------------------------------------------------------------------------------------------------------
// links: [{ name, url }]. tracking: { known, domains, source, days } from trackingSites.service, or undefined (not looked up: say nothing).
// Conversions on a site that does not have the tracking code are never counted, so an ad whose link is on another site can spend and never learn.
const listSome = (names, max = 3) => `${names.slice(0, max).map((n) => `"${n}"`).join(', ')}${names.length > max ? ` and ${names.length - max} more` : ''}`;
const sitesLine = (domains) => domains.slice(0, 4).join(', ') + (domains.length > 4 ? ` and ${domains.length - 4} more` : '');

const trackingChecks = (o, { links, tracking, platform }) => {
  if (!tracking) return;
  const usable = links.filter((l) => l.url && registrableDomain(l.url));
  if (!usable.length) return;
  const thing = platform === 'meta' ? 'Pixel' : 'conversion tag';
  if (!tracking.known) {
    if (platform === 'meta' && tracking.reason === 'unavailable') o.info('conversion', 'Which website your Pixel is installed on could not be checked just now.', 'Make sure the Pixel is on the page the ads send people to; purchases or sign-ups on a page without it are not counted.');
    else if (platform === 'google' && tracking.reason !== 'no_store' && tracking.reason !== 'no_orders') return;
    else if (platform === 'google') o.info('conversion', 'Google does not say which website your conversion tag is on, so this review cannot check it.', 'Make sure the tag is on the page the ads send people to; conversions on a page without it are not counted. Connecting your online store (Settings → Connected accounts) lets this review compare with where your sales happen.');
    return;
  }
  if (platform === 'meta' && !tracking.domains.length) {
    o.warn('conversion', `Your Pixel has not recorded any visits in the last ${tracking.days || 7} days.`, 'So it is not on any live page, or not working. The campaign would have no way to count purchases or sign-ups.', 'Open Meta Events Manager, check the Pixel is installed on your website, then come back.');
    return;
  }
  const off = usable.filter((l) => !isOnKnownSite(l.url, tracking.domains));
  const source = platform === 'meta'
    ? `In the last ${tracking.days || 7} days your Pixel recorded visits on ${sitesLine(tracking.domains)}.`
    : `Your connected store's recent orders came from ${sitesLine(tracking.domains)}. Google does not say where a conversion tag is installed, so this is judged from your store.`;
  if (!off.length) {
    o.pass('conversion', platform === 'meta' ? 'Every ad sends people to a site where your Pixel was recently active.' : 'Every ad sends people to a site your store\'s sales come from.', source);
    return;
  }
  const offSites = [...new Set(off.map((l) => registrableDomain(l.url)))];
  o.warn(
    'conversion',
    `${off.length === 1 ? 'An ad sends' : `${off.length} ads send`} people to ${offSites.length === 1 ? 'a site' : 'sites'} where your ${thing} was not seen: ${sitesLine(offSites)}.`,
    `${source} Purchases or sign-ups on ${offSites.length === 1 ? 'that site' : 'those sites'} are not counted unless the ${thing} is installed there (${listSome(off.map((l) => l.name))}).`,
    `Install the same ${thing} on ${sitesLine(offSites)}, or send these ads to a page on ${tracking.domains[0]}.`
  );
};

// ---- do the links open? ---------------------------------------------------------------------------------------------------------------------------------------------
// links: [{ name, url }]. pages: { checked, results:{[url]:{verdict,status,to,reason}} } from pageCheck.service, or undefined (not looked up: say nothing).
// A link that does not load is found out later, when the ad platform reviews the ad and rejects it. Warns only: our visit can be refused by a site that a person can open.
const shortUrl = (u) => String(u).replace(/^https?:\/\//i, '').replace(/\/$/, '').slice(0, 60);
const PAGE_PROBLEMS = {
  missing: { word: 'a page that does not exist (it answers "not found")', detail: 'Meta and Google reject ads whose page does not load, and people who click would see an error.', fix: 'Correct the address, or choose a page that exists.' },
  no_site: { word: 'a website address that does not exist', detail: 'The name could not be found on the internet, so the ad could not open anything.', fix: 'Check the spelling of the address.' },
  error: { word: 'a page whose website is returning an error', detail: 'The site answered with a server error, so people (and the ad review) may not be able to open it.', fix: 'Check the page loads, and try again after your site is working.' },
  not_public: { word: 'an address that is not a public website', detail: 'Only a website anyone on the internet can open can be used in an ad.', fix: 'Use the public address of the page.' },
  slow: { word: 'a page that did not answer in time', detail: 'The page took too long to open. A slow page loses visitors and can fail the ad review.', fix: 'Check the page loads quickly.' },
  moved: { word: 'a page that sends people somewhere else', detail: 'The link redirects away, to another site or to your home page, which is often what a removed page does. Ad reviews can reject a link that does not land on the page it promises.', fix: 'Use the address of the page people should end up on.' },
};
const pageChecks = (o, { links, pages, area = 'landing' }) => {
  if (!pages || !pages.checked) return false;
  const seen = links.filter((l) => l.url && pages.results[l.url]);
  if (!seen.length) return false;
  let problems = 0;
  Object.entries(PAGE_PROBLEMS).forEach(([verdict, text]) => {
    const hits = seen.filter((l) => pages.results[l.url].verdict === verdict);
    if (!hits.length) return;
    problems += hits.length;
    const where = verdict === 'moved' ? ` (${hits.slice(0, 2).map((l) => `${shortUrl(l.url)} → ${shortUrl(pages.results[l.url].to)}`).join('; ')})` : '';
    o.warn(area, `${hits.length === 1 ? 'A link leads' : `${hits.length} links lead`} to ${text.word}: ${listSome(hits.map((l) => l.name))}${where}.`, text.detail, text.fix);
  });
  const unsure = seen.filter((l) => pages.results[l.url].verdict === 'unsure');
  if (unsure.length) o.info(area, `${unsure.length === 1 ? 'One link' : `${unsure.length} links`} could not be checked: ${listSome(unsure.map((l) => l.name))}.`, 'The website did not let our check in, which is common and does not mean the page is broken. Open it yourself to be sure.');
  const distinctPages = new Set(seen.map((l) => l.url)).size;
  if (!problems && !unsure.length) o.pass(area, distinctPages === 1 ? 'The page the ad sends people to opens.' : `All ${distinctPages} pages the ads send people to open.`, 'Checked just now. What is on the page is not read.');
  else if (!problems) o.info(area, 'No link was found broken.', 'What is on the page is not read.');
  return true;
};

// Every link a Meta ad can send people to: its own page (or the business website), and for a carousel each card's page when it has one.
const metaLinks = (ads, organization) => ads.flatMap((a) => [
  { name: a.name, url: a.destinationUrl || (organization && organization.website) || null },
  ...asArray(a.cardLinks).map((c, i) => (c && c.url ? { name: `${a.name}, card ${i + 1}`, url: c.url, card: true } : null)).filter(Boolean),
]);

// ---- how the campaign bids ---------------------------------------------------------------------------------------------------------------------------------------
// Says what the campaign will do with the budget in plain words, and warns about the choices that commonly stop ads from spending. Never blocks: the person may know better.
const biddingChecks = (o, draft, adSets) => {
  const key = draft.bidStrategy && metaBidding.STRATEGIES[draft.bidStrategy] ? draft.bidStrategy : 'HIGHEST_VOLUME';
  const label = metaBidding.STRATEGIES[key].label;
  const money = (n) => `${Number(n)} ${draft.currency || ''}`.trim();
  const reason = draft.biddingReason && Array.isArray(draft.biddingReason.lines) ? draft.biddingReason.lines.filter(Boolean).join(' ') : null;
  const daily = (st) => (draft.budgetType === 'LIFETIME' ? Number(st.budgetAmount) / Math.max(1, Math.ceil((new Date(`${String(draft.endDate).slice(0, 10)}T23:59:59Z`) - Date.now()) / dayMs)) : Number(st.budgetAmount));
  if (key === 'HIGHEST_VOLUME') o.pass('budget', 'The campaign bids for the most results the budget can buy (Highest volume).', reason);
  else if (key === 'COST_TARGET') {
    const tight = draft.budgetStrategy !== 'CBO' && adSets.some((st) => daily(st) < Number(draft.bidAmount) * metaBidding.MIN_RESULTS_PER_DAY);
    if (tight) o.warn('budget', `The cost target of ${money(draft.bidAmount)} is high for the daily budget of some ad sets.`, `Under ${metaBidding.MIN_RESULTS_PER_DAY} results a day could be afforded at that cost, which is too few for Meta to learn from, so the ads may barely show.`, 'Raise the budget, lower the target, or choose Highest volume.');
    else o.info('budget', `The campaign aims to keep the average cost of a result near ${money(draft.bidAmount)} (Cost target).`, `${reason ? `${reason} ` : ''}Meta aims for this, it does not guarantee it, and it may not spend the whole budget if results would cost more.`);
  } else if (key === 'BID_CAP') {
    o.warn('budget', `The campaign never bids more than ${money(draft.bidAmount)} in an auction (Bid cap).`, 'A cap set too low stops the ads from winning auctions, so they may barely show and not spend the budget.', 'Use a Cost target or Highest volume unless you know the most a result is worth to you.');
  } else {
    o.info('budget', `The campaign looks for purchases worth at least ${Number(draft.roasFloor)}x what is spent (Return target).`, `${reason ? `${reason} ` : ''}It is optimised for the value of purchases, so your purchases must be reported to Meta with their value (connect your store under Settings → Connected accounts). If the floor is too high the ads may not spend the whole budget.`);
  }
  if (draft.attributionWindow && metaBidding.ATTRIBUTION[draft.attributionWindow]) o.info('conversion', `Purchases and sign-ups are credited to an ad ${metaBidding.ATTRIBUTION[draft.attributionWindow].label.toLowerCase()}.`, 'Meta\'s usual window is 7 days after a click and 1 day after a view. A shorter window counts fewer results, so costs look higher but are more strictly earned.');
  const langs = asArray(draft.languages);
  if (langs.length) o.info('audience', `The ads are for people who speak ${langs.map((l) => l.name).join(', ')}.`, 'People whose Facebook or Instagram is set to another language will not see them.');
};

// ---- Meta -----------------------------------------------------------------------------------------------------------------------------------------------------------
// input: { draft, organization, adAccount, tracking, pageConnected, standings: {[adId]: {code, reason, blocked, warning}}, placementProblems: {[adSetId]: string[]}, claimFacts, currentBrainVersion, allocationProblem, now }
const evaluateMeta = (input) => {
  const { draft, organization, adAccount, standings = {}, placementProblems = {}, claimFacts = {}, now = new Date() } = input;
  const o = makeItems();
  const adSets = asArray(draft.adSets);
  const ads = adSets.flatMap((s) => asArray(s.ads).map((a) => ({ ...a, adSetName: s.name, adSetId: s.id })));
  const text = (a) => [a.headline, a.primaryText, a.description].filter(Boolean).join(' . ');

  // plan and business context
  const fresh = draft.planFreshness;
  if (!draft.campaignPlanId) o.info('plan', 'Built without a saved plan.', 'The campaign was drafted straight from your goal and your business knowledge.');
  else if (!fresh) o.info('plan', `Built from plan #${draft.campaignPlanId}, but whether the plan matched was not recorded.`, 'This draft was made before plans were checked against the campaign.');
  else if (fresh.reusedAsHistory) o.warn('plan', 'Built from an out-of-date plan, used as background only.', `It had changed: ${asArray(fresh.changes).map((c) => c.label.replace(/\.$/, '').toLowerCase()).join('; ')}. The plan did not decide anything in this campaign.`);
  else if (fresh.status === 'unverified') o.info('plan', `Built from plan #${draft.campaignPlanId}, an older plan that cannot be confirmed.`, 'It did not record which business information or strategy it was written against; nothing contradicts it.');
  else o.pass('plan', `Built from plan #${draft.campaignPlanId}, which matched this account, budget, goal and your business knowledge when it was used.`);
  const adherence = draft.planAdherence && draft.planAdherence.objective;
  if (adherence) {
    if (adherence.kept) o.pass('plan', 'The campaign keeps the plan\'s objective.');
    else o.warn('plan', 'The campaign departs from the plan\'s objective.', adherence.reason || 'The objective differs from the one the plan recommended.');
  }
  if (draft.businessBrainVersion != null && input.currentBrainVersion != null && Number(draft.businessBrainVersion) !== Number(input.currentBrainVersion)) {
    o.warn('plan', 'Your business knowledge has changed since this draft was made.', `The draft used business information version ${draft.businessBrainVersion}; it is now version ${input.currentBrainVersion}.`, 'Reject this draft and generate a new one if the change matters to this campaign.');
  } else if (draft.businessBrainVersion != null) o.pass('plan', `Built from business information version ${draft.businessBrainVersion}, which is still current.`);

  // goal fit
  const gf = goalFit(draft.goalDescription, draft.objective);
  o[gf.level]('goal', gf.title, gf.detail || null, gf.fix || null);

  // audience and targeting
  const noGeo = adSets.filter((s) => { const g = s.targeting && s.targeting.geo_locations; return !g || !Object.values(g).some((v) => Array.isArray(v) && v.length); });
  if (noGeo.length) o.block('audience', `${noGeo.length === 1 ? 'An ad set has' : `${noGeo.length} ad sets have`} no location.`, `${noGeo.map((s) => `"${s.name}"`).join(', ')} would not know where to show ads.`, 'Add a country or area to the ad set\'s targeting.');
  else if (adSets.length) o.pass('audience', 'Every ad set has a location.');
  const narrow = adSets.filter((s) => s.targeting && s.targeting.age_min && s.targeting.age_max && s.targeting.age_max - s.targeting.age_min < 5);
  if (narrow.length) o.warn('audience', 'An age range is very narrow.', `${narrow.map((s) => `"${s.name}"`).join(', ')} targets a range of under five years, which can leave too few people to learn from.`);
  const seen = new Map();
  let overlapping = false;
  adSets.forEach((s) => { const k = json(s.targeting); if (seen.has(k)) overlapping = true; seen.set(k, s.name); });
  if (overlapping) o.warn('audience', 'Two ad sets target exactly the same people.', 'They would compete with each other in the same auctions and split what Meta can learn.', 'Give each ad set a different audience, or keep one.');
  else if (adSets.length > 1) o.pass('audience', 'The ad sets reach different audiences.');

  // conversion readiness and tracking
  if (NEEDS_PIXEL.includes(draft.objective)) {
    if (!adAccount || !adAccount.primaryPixelId) o.block('conversion', 'This objective needs conversion tracking, and this ad account has no Pixel chosen.', 'Without it Meta cannot tell which people took the action it is meant to optimise for.', 'Choose a Pixel under Meta Ads settings.');
    else o.pass('conversion', 'A Pixel is chosen for this ad account.', 'Whether the conversion event has fired recently is checked live when you approve.');
  } else {
    o.info('conversion', 'This objective does not track purchases or sign-ups.', 'You will see clicks, reach or engagement, not sales. Choose a Sales or Leads objective if you need those counted.');
  }
  if (NEEDS_PIXEL.includes(draft.objective) && adAccount && adAccount.primaryPixelId) trackingChecks(o, { links: metaLinks(ads, organization), tracking: input.tracking, platform: 'meta' });

  // budget
  if (input.allocationProblem) o.block('budget', 'The ad sets add up to more than the budget.', input.allocationProblem);
  else o.pass('budget', 'The ad set budgets add up within the campaign budget.');
  if (draft.endDate) {
    const end = new Date(`${String(draft.endDate).slice(0, 10)}T23:59:59Z`);
    const msLeft = end - (now.getTime() + 5 * 60 * 1000);
    if (msLeft < dayMs) o.block('budget', 'The end date is too close.', 'Meta needs a campaign to run for at least 24 hours.', 'Reject this draft and generate a new one with a later end date.');
    else if (msLeft < 3 * dayMs) o.warn('budget', 'The campaign would run for less than three days.', 'That is little time for delivery to settle.');
    else o.pass('budget', 'The run length is long enough.');
  }
  biddingChecks(o, draft, adSets);
  if (draft.catalogId) {
    o.info('creative', `The ads promote products from your catalog "${draft.catalogName}" (product set "${draft.productSetName}").`, `${draft.catalogReason && Array.isArray(draft.catalogReason.lines) ? `${draft.catalogReason.lines.join(' ')} ` : ''}Meta shows each person the products from this set that suit them, with the picture and name taken from the catalog, so the ads here carry only your message and the link.`);
  } else if (draft.objective === 'OUTCOME_SALES') {
    o.info('creative', 'This sales campaign uses your own pictures, not a product catalog.', 'If your store is connected to Meta with a product catalog (for Shopify, the Facebook & Instagram app), catalog ads can show each person the products they looked at.');
  }
  o.info('budget', 'Meta\'s minimum budget is checked when you approve.', 'It depends on your account\'s currency and billing event, and is asked of Meta at that moment.');

  // landing page
  // Each ad goes to its own link when it has one, otherwise to the business website.
  const site = organization && organization.website;
  const links = ads.map((a) => ({ name: a.name, url: a.destinationUrl || site || null }));
  const missing = links.filter((l) => !l.url);
  const insecure = links.filter((l) => l.url && /^http:\/\//i.test(l.url));
  const distinct = new Set(links.filter((l) => l.url).map((l) => l.url)).size;
  if (missing.length) o.block('landing', missing.length === links.length && !site ? 'There is no website to send people to.' : `${missing.length === 1 ? 'An ad has' : `${missing.length} ads have`} no destination link: ${missing.slice(0, 3).map((l) => `"${l.name}"`).join(', ')}.`, 'Approving would create real ads with no destination.', 'Enter a link for the ad, or add your website under Brand Setup.');
  else if (insecure.length) o.warn('landing', insecure.length === links.length && !ads.some((a) => a.destinationUrl) ? 'Your website address is not secure (http).' : `${insecure.length === 1 ? 'An ad sends' : `${insecure.length} ads send`} people to an address that is not secure (http).`, 'Browsers warn people before opening it, which loses visitors.');
  else o.pass('landing', distinct > 1 ? `Ads send people to ${distinct} different pages.` : ads.some((a) => a.destinationUrl) ? 'Ads will send people to the link you entered.' : 'Ads will send people to your website.');
  const metaPagesChecked = pageChecks(o, { links: [...links, ...metaLinks(ads, organization).filter((l) => l.card)].filter((l) => l.url), pages: input.pages });
  o.info('landing', metaPagesChecked ? 'What is on the landing page is not read here.' : 'The landing page itself is not opened or read here.', 'Check that the page matches what the ads promise (offer, product, price).');

  // creative and asset match
  ads.forEach((a) => {
    const st = standings[a.id];
    if (!a.creativeSourceType || !a.creativeSourceId) o.block('creative', `Ad "${a.name}" has no creative.`, null, 'Choose a creative for this ad.');
    else if (st && st.missing) o.block('creative', `Ad "${a.name}" uses a creative that no longer exists or is not finished.`, null, 'Choose a different creative.');
    else if (st && st.blocked) o.block('creative', `Ad "${a.name}" uses a creative that cannot be used.`, st.blocked, 'Choose a different creative.');
    else if (st && st.warning) o.warn('creative', `Ad "${a.name}" uses a creative that has not been approved.`, st.warning, 'Approve it in the Library, or choose a different one.');
  });
  adSets.forEach((s) => asArray(placementProblems[s.id]).forEach((p) => o.block('creative', `Placement problem in ad set "${s.name}".`, p, 'Change the placement or the creative.')));
  const creativeProblems = o.items.filter((i) => i.area === 'creative');
  if (ads.length && !creativeProblems.length) o.pass('creative', 'Every ad has a usable creative that fits its placement.');
  adSets.forEach((s) => {
    const own = asArray(s.ads);
    if (own.length > 1 && new Set(own.map((a) => `${a.creativeSourceType}:${a.creativeSourceId}`)).size === 1) o.warn('creative', `All ads in "${s.name}" use the same creative.`, 'With nothing different to compare, the ads cannot show which message works better.');
  });

  // ad copy
  const emptyCopy = ads.filter((a) => !String(a.headline || '').trim() || !String(a.primaryText || '').trim());
  if (emptyCopy.length) o.block('copy', `${emptyCopy.length === 1 ? 'An ad has' : `${emptyCopy.length} ads have`} no headline or no main text.`, emptyCopy.map((a) => `"${a.name}"`).join(', '));
  const longHeadline = ads.filter((a) => String(a.headline || '').length > 40);
  if (longHeadline.length) o.warn('copy', 'Some headlines are long enough to be cut off.', longHeadline.map((a) => `"${a.name}" (${a.headline.length} characters)`).join(', ') + '. Headlines over about 40 characters may be shortened on phones.');
  const dupes = new Set(); const dupSeen = new Set();
  ads.forEach((a) => { const k = normText(`${a.headline}|${a.primaryText}`); if (dupSeen.has(k)) dupes.add(a.name); dupSeen.add(k); });
  if (dupes.size) o.warn('copy', 'Two ads have identical wording.', [...dupes].map((n) => `"${n}"`).join(', ') + ' repeats another ad, so it adds nothing to compare.');
  const unsupported = [];
  ads.forEach((a) => { const r = checkClaims(text(a), claimFacts); r.blocked.forEach((b) => unsupported.push({ ad: a.name, text: b.text, type: b.type })); });
  if (unsupported.length) o.warn('copy', `${unsupported.length === 1 ? 'An ad makes a promise' : 'Ads make promises'} your business has not stated.`, unsupported.slice(0, 4).map((u) => `"${u.text}" in "${u.ad}" (${u.type})`).join('; '), 'A price, discount, guarantee or statistic must be true. Reject this draft and generate again, or add the fact to your product or brand details.');
  else if (ads.length && !emptyCopy.length) o.pass('copy', 'No unsupported prices, discounts, guarantees or statistics in the ad copy.');

  // policy
  const allText = [draft.goalDescription, ...ads.map(text)].filter(Boolean).join(' . ');
  if (draft.specialAdCategory === 'NONE') {
    const hit = CATEGORY_HINTS.find((c) => c.re.test(allText));
    if (hit) o.warn('policy', `This looks like ${hit.label} advertising, but no special ad category is declared.`, 'Meta requires a declaration for housing, jobs, credit and political ads. Under-declaring can get ads rejected or the account restricted.', `If it applies, reject this draft and generate a new one with the ${hit.category} category.`);
    else o.pass('policy', 'Nothing in the goal or copy suggests a special ad category is needed.');
  } else o.pass('policy', `A special ad category (${draft.specialAdCategory}) is declared and its targeting limits are applied.`);
  if (RISKY_CLAIMS.test(allText)) o.warn('policy', 'Some wording may be reviewed by Meta.', 'Phrases like guaranteed results, miracle or cure, before-and-after and instant results are often rejected.');

  // learning volume
  const conversionBased = NEEDS_PIXEL.includes(draft.objective);
  if (conversionBased && adSets.length >= 3) o.warn('learning', `Your budget is split across ${adSets.length} ad sets.`, 'Each ad set has to gather results before Meta can optimise it. Fewer ad sets learn faster on a small budget.');
  else if (adSets.length) o.pass('learning', adSets.length === 1 ? 'One ad set keeps all the budget together.' : 'The number of ad sets is reasonable for the budget.');

  return finish('meta', draft.id, o.items, now);
};

// ---- Google ---------------------------------------------------------------------------------------------------------------------------------------------------------
// input: { draft, tracking, claimFacts, currentBrainVersion, now }
const evaluateGoogle = (input) => {
  const { draft, claimFacts = {}, now = new Date() } = input;
  const o = makeItems();
  const adGroups = asArray(draft.adGroups);
  const assetGroups = asArray(draft.assetGroups);
  const isPmax = draft.advertisingChannelType === 'PERFORMANCE_MAX';

  const fresh = draft.planFreshness;
  if (!draft.googleCampaignPlanId) o.info('plan', 'Built without a saved plan.');
  else if (!fresh) o.info('plan', `Built from plan #${draft.googleCampaignPlanId}, but whether the plan matched was not recorded.`);
  else if (fresh.reusedAsHistory) o.warn('plan', 'Built from an out-of-date plan, used as background only.', `It had changed: ${asArray(fresh.changes).map((c) => c.label.replace(/\.$/, '').toLowerCase()).join('; ')}. The plan did not decide anything in this campaign.`);
  else if (fresh.status === 'unverified') o.info('plan', `Built from plan #${draft.googleCampaignPlanId}, an older plan that cannot be confirmed.`);
  else o.pass('plan', `Built from plan #${draft.googleCampaignPlanId}, which matched this account, budget, goal and your business knowledge when it was used.`);
  const ch = draft.planAdherence && draft.planAdherence.channelType;
  if (ch) { if (ch.kept) o.pass('plan', 'The campaign keeps the plan\'s campaign type.'); else o.warn('plan', 'The campaign type differs from the plan.', ch.reason); }
  if (draft.businessBrainVersion != null && input.currentBrainVersion != null && Number(draft.businessBrainVersion) !== Number(input.currentBrainVersion)) {
    o.warn('plan', 'Your business knowledge has changed since this draft was made.', `The draft used business information version ${draft.businessBrainVersion}; it is now version ${input.currentBrainVersion}.`, 'Reject this draft and generate a new one if the change matters to this campaign.');
  } else if (draft.businessBrainVersion != null) o.pass('plan', `Built from business information version ${draft.businessBrainVersion}, which is still current.`);

  o[draft.goalDescription ? 'pass' : 'info']('goal', draft.goalDescription ? `Built for your goal: "${String(draft.goalDescription).slice(0, 120)}".` : 'The goal was not recorded for this draft.');
  if (isPmax && draft.merchantId) {
    o.info('creative', `The campaign advertises the products of your Merchant Center${draft.merchantName ? ` "${draft.merchantName}"` : ''} (account ${draft.merchantId}).`, `${draft.retailReason && Array.isArray(draft.retailReason.lines) ? `${draft.retailReason.lines.join(' ')} ` : ''}Google builds product ads from your product feed, so prices, stock and pictures come from the feed. Products that are not approved in Merchant Center will not show.`);
  } else if (isPmax) {
    o.info('creative', 'This Performance Max campaign is not connected to a product feed.', 'If you sell products online, linking your Merchant Center to this Google Ads account lets Google show your products with their prices.');
  }

  // budget
  if (draft.endDate) {
    const end = new Date(`${String(draft.endDate).slice(0, 10)}T23:59:59Z`);
    const msLeft = end - now.getTime();
    if (msLeft < dayMs) o.block('budget', 'The end date is too close.', 'The campaign must run for at least a day.', 'Reject this draft and generate a new one with a later end date.');
    else o.pass('budget', 'The run length is long enough.');
  }
  const adv = draft.budgetAdvisory;
  if (adv && adv.status === 'low') o.warn('budget', 'The daily budget is low for what conversions have cost in this account.', `Your recent average cost per conversion is ${adv.averageCpa} ${adv.currency}; Google suggests a daily budget of about ${adv.recommendedDailyBudget} ${adv.currency}, and this is ${adv.dailyBudget}.`);
  else if (adv && adv.status === 'ok') o.pass('budget', 'The daily budget covers about three conversions at your recent average cost.');
  else o.info('budget', 'There is not enough conversion history to judge the budget.', 'Google\'s guidance (a daily budget of at least three times your cost per conversion) needs recent results in this account.');

  // conversion / bidding
  const bidding = draft.bidding || {};
  const smart = ['MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CONVERSION_VALUE', 'TARGET_CPA', 'TARGET_ROAS'].includes(bidding.strategy);
  if (smart && bidding.signals && bidding.signals.trackingSetUp === false) o.block('conversion', 'The bidding strategy needs conversion tracking, and none is set up on this account.', null, 'Set up conversion tracking in Google Ads, or choose a click-based goal.');
  else if (smart) o.pass('conversion', 'The bidding strategy optimises for conversions, and tracking is available.');
  else if (bidding.strategy) o.info('conversion', 'The campaign bids for clicks, not conversions.', 'You will see visits, not sales or enquiries, unless conversion tracking is set up.');
  if (smart && !(bidding.signals && bidding.signals.trackingSetUp === false)) {
    const links = [...asArray(draft.ads).map((a) => ({ name: a.name || a.headline || 'ad', url: a.finalUrl })), ...adGroups.flatMap((g) => asArray(g.ads).map((a) => ({ name: g.name || a.name || 'ad group', url: a.finalUrl }))), ...assetGroups.map((g) => ({ name: g.name || 'asset group', url: g.finalUrl }))];
    trackingChecks(o, { links, tracking: input.tracking, platform: 'google' });
  }

  // landing page
  const urls = [...asArray(draft.ads).map((a) => a.finalUrl), ...adGroups.flatMap((g) => asArray(g.ads).map((a) => a.finalUrl)), ...assetGroups.map((g) => g.finalUrl)].filter(Boolean);
  if (!urls.length) o.block('landing', 'No ad has a landing page.', null, 'Add your website under Brand Setup, or give a landing page URL.');
  else if (urls.some((u) => /^http:\/\//i.test(u))) o.warn('landing', 'A landing page address is not secure (http).');
  else o.pass('landing', 'Every ad sends people to a landing page.');
  const googleLinks = [...asArray(draft.ads).map((a) => ({ name: a.name || a.headline || 'ad', url: a.finalUrl })), ...adGroups.flatMap((g) => asArray(g.ads).map((a) => ({ name: g.name || a.name || 'ad group', url: a.finalUrl }))), ...assetGroups.map((g) => ({ name: g.name || 'asset group', url: g.finalUrl }))].filter((l) => l.url);
  const sitelinkLinks = isPmax ? [] : asArray(draft.assets && draft.assets.sitelinks).map((x) => ({ name: x.linkText, url: x.finalUrl })).filter((l) => l.url);
  const googlePagesChecked = pageChecks(o, { links: [...googleLinks, ...sitelinkLinks], pages: input.pages });
  o.info('landing', googlePagesChecked ? 'What is on the landing page is not read here.' : 'The landing page itself is not opened or read here.', 'Check that it matches the keywords and offer in the ads.');

  // sitelinks (Search): the extra links under the ad
  if (!isPmax) {
    const sl = asArray(draft.assets && draft.assets.sitelinks);
    if (!sl.length) o.info('creative', 'No sitelinks are set.', 'Sitelinks add extra links under the ad, such as About us or a category page. Google shows them only when there are at least two.', 'Add two or more from the pages of your site on this draft.');
    else if (sl.length < 2) o.warn('creative', 'Only one sitelink is set, and Google shows none unless there are at least two.', 'It will not be created as it is.', 'Add another sitelink, or remove this one.');
    else {
      const off = sl.filter((x) => urls.length && !urls.some((u) => sameSite(u, x.finalUrl)));
      const plain = sl.filter((x) => /^http:\/\//i.test(x.finalUrl));
      if (off.length) o.warn('creative', `${off.length === 1 ? 'A sitelink leads' : `${off.length} sitelinks lead`} to a different site from the ads: ${off.slice(0, 3).map((x) => `"${x.linkText}"`).join(', ')}.`, 'People who tap it leave the site the ad promised, and conversion tracking on your own site will not see them.', 'Point it at a page of the same site, or remove it.');
      else if (plain.length) o.warn('creative', `${plain.length === 1 ? 'A sitelink uses' : `${plain.length} sitelinks use`} an address that is not secure (http).`, 'Browsers warn people before opening it, which loses visitors.', 'Use the https address of the page.');
      else o.pass('creative', `${sl.length} sitelinks will be added under the ads.`, `People can go straight to ${sl.slice(0, 4).map((x) => x.linkText).join(', ')}${sl.length > 4 ? ' and more' : ''}.`);
      if (!googlePagesChecked) o.info('landing', 'The sitelink pages are not opened here.', 'Check that each one loads and matches its words before approving.');
    }
  }

  // keywords (Search)
  if (!isPmax) {
    const noKeywords = adGroups.filter((g) => !asArray(g.keywords).length);
    if (!adGroups.length || noKeywords.length) o.block('keywords', noKeywords.length ? `${noKeywords.length} ad group${noKeywords.length === 1 ? ' has' : 's have'} no keywords.` : 'The campaign has no ad groups.', null, 'Reject this draft and generate a new one.');
    else o.pass('keywords', 'Every ad group has keywords.');
    const broad = adGroups.flatMap((g) => asArray(g.keywords)).filter((k) => k && k.matchType === 'BROAD').length;
    const total = adGroups.flatMap((g) => asArray(g.keywords)).length;
    if (total && broad / total > 0.5 && !smart) o.warn('keywords', 'Most keywords are broad match without conversion-based bidding.', 'Broad match without a conversion goal can spend on loosely related searches.');
    if (asArray(draft.negativeKeywords).length) o.pass('keywords', `${draft.negativeKeywords.length} negative keyword${draft.negativeKeywords.length === 1 ? '' : 's'} will keep out irrelevant searches.`);
    else o.info('keywords', 'No negative keywords were added.', 'Review search terms after launch and add negatives for searches you do not want.');
  }

  // creative: text limits, assets
  const bad = [];
  adGroups.forEach((g) => asArray(g.ads).forEach((a) => {
    const hs = asArray(a.headlines); const ds = asArray(a.descriptions);
    if (hs.length < 3) bad.push(`"${g.name}" has fewer than 3 headlines`);
    if (ds.length < 2) bad.push(`"${g.name}" has fewer than 2 descriptions`);
    if (hs.some((h) => String(h).length > 30)) bad.push(`"${g.name}" has a headline over 30 characters`);
    if (ds.some((d) => String(d).length > 90)) bad.push(`"${g.name}" has a description over 90 characters`);
  }));
  if (isPmax) assetGroups.forEach((g) => {
    if (!asArray(g.landscapeCreativeIds).length) bad.push(`"${g.name}" has no landscape (16:9) image`);
    if (!asArray(g.squareCreativeIds).length) bad.push(`"${g.name}" has no square (1:1) image`);
    if (asArray(g.headlines).length < 3) bad.push(`"${g.name}" has fewer than 3 headlines`);
  });
  if (bad.length) o.block('creative', 'Some ads are missing what Google requires.', bad.slice(0, 6).join('; '));
  else if (adGroups.length || assetGroups.length) o.pass('creative', 'Every ad has the headlines, descriptions and images Google requires.');
  if (isPmax) assetGroups.forEach((g) => {
    const sel = g.creativeSelection || {};
    const unreviewed = [...asArray(sel.landscape), ...asArray(sel.square)].filter((r) => r && r.source === 'person' && r.qualityStatus && r.qualityStatus !== 'passed' && r.approvalStatus !== 'approved');
    if (unreviewed.length) o.warn('creative', `${unreviewed.length} image${unreviewed.length === 1 ? '' : 's'} in "${g.name}" ${unreviewed.length === 1 ? 'was' : 'were'} chosen while still waiting for review.`, null, 'Approve them in the Library.');
  });

  // ad copy
  const copy = [
    ...adGroups.flatMap((g) => asArray(g.ads).flatMap((a) => [...asArray(a.headlines), ...asArray(a.descriptions)])),
    ...assetGroups.flatMap((g) => [...asArray(g.headlines), ...asArray(g.longHeadlines), ...asArray(g.descriptions)]),
  ].filter(Boolean).join(' . ');
  const claims = checkClaims(copy, claimFacts).blocked;
  if (claims.length) o.warn('copy', 'The ad copy makes promises your business has not stated.', claims.slice(0, 4).map((c) => `"${c.text}" (${c.type})`).join('; '), 'A price, discount, guarantee or statistic must be true. Reject this draft and generate again, or add the fact to your product or brand details.');
  else if (copy) o.pass('copy', 'No unsupported prices, discounts, guarantees or statistics in the ad copy.');

  // policy
  if (RISKY_CLAIMS.test(`${draft.goalDescription || ''} . ${copy}`)) o.warn('policy', 'Some wording may be reviewed by Google.', 'Phrases like guaranteed results, miracle or cure, and instant results are often disapproved.');
  else if (copy) o.pass('policy', 'No wording that usually triggers policy review.');
  if (draft.containsEuPoliticalAdvertising === true) o.info('policy', 'You declared this campaign contains political advertising aimed at the European Union.');

  return finish('google', draft.id, o.items, now);
};

// ---- the gate ---------------------------------------------------------------------------------------------------------------------------------------------------------
const assertNoBlockers = (scorecard) => {
  if (scorecard.verdict !== 'blocked') return;
  const blockers = scorecard.items.filter((i) => i.level === 'block');
  throw new AppError(
    `This campaign can't be approved yet: ${blockers.slice(0, 3).map((b) => b.title.replace(/\.$/, '')).join('; ')}${blockers.length > 3 ? `; and ${blockers.length - 3} more` : ''}. Nothing was created on the ad platform.`,
    400, 'CAMPAIGN_REVIEW_BLOCKED',
    { blockers: blockers.map((b) => ({ area: b.area, title: b.title, detail: b.detail, fix: b.fix })) }
  );
};


// ---- gathering what the checks need, then scoring ---------------------------------------------------------------------------------------------------------------
const plain = (row) => (row && typeof row.toJSON === 'function' ? row.toJSON() : row);

// Everything the business has on file that a price, offer or statistic in an ad could rest on, plus the person's own goal wording.
const claimFactsFor = async (organizationId, goalDescription) => {
  const [organization, brandProfile, products] = await Promise.all([
    Organization.findByPk(organizationId),
    BrandProfile.findOne({ where: { organizationId } }),
    Product.findAll({ where: { organizationId }, include: [{ model: ProductVariant, as: 'variants' }], limit: 50 }),
  ]);
  const own = [goalDescription, ...products.map((p) => [p.name, p.description, p.usp, p.price != null ? String(Number(p.price)) : '', ...(p.variants || []).map((v) => `${v.name} ${v.price != null ? Number(v.price) : ''}`)].filter(Boolean).join(' '))];
  return { product: null, brandProfile, organization, ownWords: own.filter(Boolean).join(' . ') };
};

const scoreMeta = async (organizationId, userId, draftId) => {
  const builder = require('./campaignBuilder.service'); // required here: the builder requires this module to gate approval
  const draft = plain(await builder.getDraft(organizationId, userId, draftId));
  const adSets = draft.adSets || [];
  const [organization, adAccount, claimFacts, stamp, tracking] = await Promise.all([
    Organization.findByPk(organizationId, { attributes: ['id', 'website'] }).then(businessWebsite.fillBlank),
    MetaAdAccount.findOne({ where: { id: draft.adAccountId, organizationId }, attributes: ['id', 'primaryPixelId', 'currency'] }),
    claimFactsFor(organizationId, draft.goalDescription),
    brainVersions.stampFor(organizationId, 'meta').catch(() => ({})),
    NEEDS_PIXEL.includes(draft.objective) ? trackingSites.forMeta(organizationId, draft.adAccountId) : Promise.resolve(undefined),
  ]);
  const standings = {};
  const placementProblems = {};
  for (const s of adSets) {
    for (const a of s.ads || []) {
      if (!a.creativeSourceType || !a.creativeSourceId) continue;
      const st = await adAssets.assessOne(organizationId, a.creativeSourceType, a.creativeSourceId, { placement: s.placement });
      standings[a.id] = st ? { blocked: st.blocked, warning: st.warning } : { missing: true };
    }
    placementProblems[s.id] = builder.checkPlacementCompatibility(s.placement, await builder.resolveAdAssets(organizationId, (s.ads || []).filter((a) => a.creativeSourceType && a.creativeSourceId)));
  }
  const allocationProblem = builder.findAllocationProblem({ budgetStrategy: draft.budgetStrategy, budgetAmount: draft.budgetAmount, adSets, currency: draft.currency });
  const pages = await pageCheck.check(adSets.flatMap((st) => (st.ads || []).flatMap((a) => [a.destinationUrl || (organization && organization.website), ...asArray(a.cardLinks).map((c) => c && c.url)])));
  return evaluateMeta({ draft, organization, adAccount, tracking, pages, standings, placementProblems, claimFacts, currentBrainVersion: stamp.businessBrainVersion, allocationProblem });
};

const scoreGoogle = async (organizationId, userId, draftId) => {
  const builder = require('./googleCampaignBuilder.service');
  const draft = plain(await builder.getDraft(organizationId, userId, draftId));
  const conversionBased = ['MAXIMIZE_CONVERSIONS', 'MAXIMIZE_CONVERSION_VALUE', 'TARGET_CPA', 'TARGET_ROAS'].includes(draft.bidding && draft.bidding.strategy);
  const [claimFacts, stamp, tracking] = await Promise.all([
    claimFactsFor(organizationId, draft.goalDescription),
    brainVersions.stampFor(organizationId, 'google').catch(() => ({})),
    conversionBased ? trackingSites.forGoogle(organizationId) : Promise.resolve(undefined),
  ]);
  const isPmax = draft.advertisingChannelType === 'PERFORMANCE_MAX';
  const pages = await pageCheck.check([
    ...asArray(draft.ads).map((a) => a.finalUrl),
    ...asArray(draft.adGroups).flatMap((g) => asArray(g.ads).map((a) => a.finalUrl)),
    ...asArray(draft.assetGroups).map((g) => g.finalUrl),
    ...(isPmax ? [] : asArray(draft.assets && draft.assets.sitelinks).map((x) => x.finalUrl)),
  ].filter(Boolean));
  return evaluateGoogle({ draft, tracking, pages, claimFacts, currentBrainVersion: stamp.businessBrainVersion });
};

const scoreDraft = (platform, organizationId, userId, draftId) => (platform === 'google' ? scoreGoogle : scoreMeta)(organizationId, userId, draftId);

// ---- the optional AI review ---------------------------------------------------------------------------------------------------------------------------------------
// Four judgments a plain-code check cannot make: does the campaign fit the business, does the audience logic hold, do the creatives say what the goal needs, is the whole thing
// coherent. It reads the draft and the business knowledge; it is told never to forecast results, and any recommendation that does is dropped.
const AI_AREAS = [['business_fit', 'Fit with your business'], ['audience_logic', 'Audience logic'], ['creative_message_fit', 'Creative and message fit'], ['strategic_coherence', 'Strategic coherence']];
const FORECAST = /\b(roas|return on ad spend|guaranteed?|will (?:generate|earn|bring|deliver|produce|result)|expect(?:ed)? (?:to )?(?:get|earn|see|\d)|\d+\s?x\b|\d+\s?%\s?(?:increase|more|growth|uplift))\b/i;
const clipText = (v, n) => String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, n);

const REVIEW_SYSTEM = `You review a proposed advertising campaign before a person approves it. You judge four things only: business_fit (does the campaign fit what this business sells and who it serves), audience_logic (does the targeting make sense for that), creative_message_fit (do the ads and creatives say what the goal needs, and do they agree with each other), strategic_coherence (do objective, budget, structure and copy pull in the same direction).
Rules: use ONLY facts in the campaign and business context given. Do NOT predict results: never state or imply expected sales, leads, clicks, ROAS or percentages of improvement, and never promise success. Be specific and short. A verdict is "good" or "concern"; use "concern" only when you can name the problem.
Respond with ONLY a JSON object: {"areas":[{"area":"business_fit|audience_logic|creative_message_fit|strategic_coherence","verdict":"good|concern","note":"one or two sentences"}],"recommendations":["a concrete change, only if there is a real concern"]}`;

const summariseMeta = (d) => [
  `Platform: Meta. Objective: ${d.objective}. Budget: ${d.budgetAmount} ${d.currency} (${d.budgetType}). Special ad category: ${d.specialAdCategory}.`,
  `Goal: ${d.goalDescription || 'not recorded'}`,
  ...(d.adSets || []).map((s) => `Ad set "${s.name}" (${s.allocationPercent}% of budget, placement ${s.placement}): targeting ${json(s.targeting).slice(0, 400)}\n${(s.ads || []).map((a) => `  Ad "${a.name}": headline "${a.headline}" / text "${clipText(a.primaryText, 200)}" / cta ${a.ctaType} / creative ${a.creativeSourceType} #${a.creativeSourceId}`).join('\n')}`),
].join('\n');
const summariseGoogle = (d) => [
  `Platform: Google ${d.advertisingChannelType}. Daily budget: ${d.dailyBudget} ${d.currency}. Bidding: ${(d.bidding && d.bidding.strategy) || 'unknown'}.`,
  `Goal: ${d.goalDescription || 'not recorded'}`,
  ...(d.adGroups || []).map((g) => `Ad group "${g.name}" (${g.intent || 'no intent'}): keywords ${(g.keywords || []).map((k) => k.text).slice(0, 12).join(', ')}\n${(g.ads || []).map((a) => `  Headlines: ${(a.headlines || []).join(' | ')}; descriptions: ${(a.descriptions || []).join(' | ')}`).join('\n')}`),
  ...(d.assetGroups || []).map((g) => `Asset group "${g.name}": headlines ${(g.headlines || []).join(' | ')}; descriptions ${(g.descriptions || []).join(' | ')}`),
].join('\n');

// -> the stored review: { areas[], recommendations[], reviewedAt, draftUpdatedAt }. Throws a clean 502 when the provider fails.
const runAiReview = async (platform, organizationId, userId, draftId) => {
  await assertMembership(organizationId, userId, ['owner', 'admin', 'editor']); // it spends AI credits and saves the review on the draft
  const builder = require(platform === 'google' ? './googleCampaignBuilder.service' : './campaignBuilder.service');
  const draft = plain(await builder.getDraft(organizationId, userId, draftId));
  if (draft.status !== 'draft') throw new AppError('Only a draft that has not been approved can be reviewed.', 400, 'VALIDATION_ERROR');
  const context = await buildContext(organizationId);
  let raw;
  try {
    raw = await aiProvider.generateText({
      json: true,
      schema: schemas.campaignReview({ areas: AI_AREAS.map(([k]) => k) }),
      system: REVIEW_SYSTEM,
      prompt: `Business context:\n${formatContextAsText(context).slice(0, 6000)}\n\nProposed campaign:\n${platform === 'google' ? summariseGoogle(draft) : summariseMeta(draft)}`,
      maxTokens: 1200,
    });
  } catch (err) {
    console.error('[campaignReview] AI call failed:', err.message);
    throw new AppError('Could not run the AI review right now. Please try again.', 502, 'AI_PROVIDER_ERROR');
  }
  const parsed = parseAiJson(raw);
  if (!parsed || !Array.isArray(parsed.areas)) {
    aiLog.failure({ operation: 'campaignReview', kind: 'invalid_shape', raw, detail: 'no areas' });
    throw new AppError('Could not read the AI review. Please try again.', 502, 'AI_PARSE_ERROR');
  }
  const labels = Object.fromEntries(AI_AREAS);
  const areas = AI_AREAS.map(([key]) => {
    const found = parsed.areas.find((a) => a && a.area === key);
    if (!found) return null;
    const note = clipText(found.note, 320);
    // a note that forecasts results is replaced, never shown; a "concern" with no note names nothing and is shown as the missing review it is
    if (FORECAST.test(note)) return { area: key, label: labels[key], verdict: 'concern', note: 'The reviewer gave a forecast, which this review does not allow. Judge this area yourself.' };
    return { area: key, label: labels[key], verdict: found.verdict === 'concern' ? 'concern' : 'good', note };
  }).filter(Boolean);
  const recommendations = (Array.isArray(parsed.recommendations) ? parsed.recommendations : []).map((r) => clipText(r, 240)).filter((r) => r && !FORECAST.test(r)).slice(0, 4);
  const review = { areas, recommendations, reviewedAt: new Date().toISOString(), draftUpdatedAt: draft.updatedAt || null };
  const Model = platform === 'google' ? require('../models').GoogleCampaignDraft : require('../models').CampaignDraft;
  await Model.update({ aiReview: review }, { where: { id: draftId, organizationId } });
  return review;
};

// The scorecard and the stored AI review, as the page shows them.
const reviewDraft = async (platform, organizationId, userId, draftId) => {
  const scorecard = await scoreDraft(platform, organizationId, userId, draftId);
  const builder = require(platform === 'google' ? './googleCampaignBuilder.service' : './campaignBuilder.service');
  const draft = plain(await builder.getDraft(organizationId, userId, draftId));
  return { scorecard, aiReview: draft.aiReview || null };
};

// Called at the start of approval for a draft that has not been approved yet.
const gateApproval = async (platform, organizationId, userId, draftId) => assertNoBlockers(await scoreDraft(platform, organizationId, userId, draftId));

module.exports = { scoreDraft, reviewDraft, runAiReview, gateApproval, claimFactsFor, FORECAST, evaluateMeta, evaluateGoogle, assertNoBlockers, goalFit, AREAS, AREA_LABEL };
