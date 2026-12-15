// A small, stateful stand-in for Meta's Marketing API. It remembers everything "created" on it, can be told to fail the Nth write in the three ways real networks fail,
// and records every request, so a test can state exactly what must and must not have been sent.
const axios = require('axios');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// SPEND SAFEGUARD. This platform only ever creates things paused; a person switches them on in Meta Ads Manager. If any code path ever asks Meta for an ACTIVE object, the real
// account would start spending, so the fake refuses it and the test that caused it fails.
const refuseActive = (url, body, params) => {
  const status = String((params && params.status) || (body && typeof body === 'object' && body.status) || '').toUpperCase();
  if (status === 'ACTIVE') throw new Error(`SPEND BLOCKED in tests: a request to ${url} asked Meta for status ACTIVE. This platform must create everything PAUSED.`);
};

// `firedEvents`: null means every pixel event has fired; an array lists the only events that have. `eventCheckFails` makes the event lookup itself error.
// `pixelHosts`: { 'shop.com': 120 } is what a Pixel's host report (GET /{pixel}/stats?aggregation=host) returns, split over two hourly buckets; null returns no rows. `statsFails` makes it error.
// `catalogs`: [{ id: 'cat1', name: 'Shop', vertical: 'commerce', sets: [{ id: 'set1', name: 'All products', count: 40 }] }] is what the ad account's business holds (reads: the ad account's business,
// /{business}/owned_product_catalogs, /{catalog}/product_sets, /{set}); null = the business has no catalogs. `catalogFails` makes those reads error.
// `localeFails` makes the language lookup (GET /search?type=adlocale) error. `locales` overrides what it knows: { Hindi: [{ key: 46, name: 'Hindi' }] }.
const LOCALES = {
  English: [{ key: 6, name: 'English (US)' }, { key: 24, name: 'English (UK)' }, { key: 1001, name: 'English Pidgin' }],
  Hindi: [{ key: 46, name: 'Hindi' }], Spanish: [{ key: 23, name: 'Spanish' }, { key: 7, name: 'Spanish (Spain)' }], French: [{ key: 9, name: 'French (France)' }], Tamil: [{ key: 52, name: 'Tamil' }],
};
// What Meta documents for bidding: a cost target or bid cap needs an amount; a minimum return needs a floor (scaled by 10000) and optimises for VALUE, with no amount;
// attribution windows are 1 or 7 days; locales are numbers. A request that breaks one is refused the way Meta refuses it.
const checkBiddingRules = (params) => {
  const refuse = (message) => { const err = new Error(message); err.response = { status: 400, data: { error: { message } } }; throw err; };
  const strategy = params.bid_strategy;
  if (['COST_CAP', 'LOWEST_COST_WITH_BID_CAP'].includes(strategy) && !(Number.isInteger(params.bid_amount) && params.bid_amount > 0) && !params.__campaignLevel) refuse(`bid_amount is required for ${strategy}`);
  if (strategy === 'LOWEST_COST_WITH_MIN_ROAS') {
    if (params.bid_amount !== undefined) refuse('bid_amount cannot be set with LOWEST_COST_WITH_MIN_ROAS');
    if (params.optimization_goal && params.optimization_goal !== 'VALUE') refuse('LOWEST_COST_WITH_MIN_ROAS needs optimization_goal VALUE');
    const c = params.bid_constraints ? JSON.parse(params.bid_constraints) : null;
    if (!c || !Number.isInteger(c.roas_average_floor) || c.roas_average_floor <= 0) refuse('bid_constraints.roas_average_floor must be a positive integer (the ROAS scaled by 10000)');
  }
  if (params.bid_constraints && strategy !== 'LOWEST_COST_WITH_MIN_ROAS' && !params.__campaignLevel) refuse('bid_constraints only goes with LOWEST_COST_WITH_MIN_ROAS');
  if (params.attribution_spec) {
    const spec = JSON.parse(params.attribution_spec);
    for (const w of spec) if (!['CLICK_THROUGH', 'VIEW_THROUGH'].includes(w.event_type) || ![1, 7].includes(w.window_days)) refuse('invalid attribution_spec');
  }
  if (params.targeting) { const t = JSON.parse(params.targeting); if (t.locales && !(Array.isArray(t.locales) && t.locales.every(Number.isInteger))) refuse('targeting.locales must be a list of numbers'); }
};

const create = ({ eligiblePages = null, latencyMs = 0, firedEvents = null, eventCheckFails = false, lastFiredEdgeFails = false, pixelHosts = null, statsFails = false, localeFails = false, locales = null, catalogs = null, catalogFails = false, pixels = ['PX123', 'PX9', 'PX1', 'PX2', 'PXB', 'PXC'], pixelsFail = false } = {}) => {
  const state = { objects: [], posts: [], gets: [], plan: null, seq: 0, eligiblePages, firedEvents, eventCheckFails, lastFiredEdgeFails, pixelHosts, statsFails, localeFails, locales, catalogs, catalogFails, pixels, pixelsFail };
  const origGet = axios.get;
  const origPost = axios.post;
  const origDelete = axios.delete;

  axios.delete = async (url, opts = {}) => {
    state.deletes = state.deletes || [];
    state.deletes.push({ url, params: opts.params });
    const id = String(url).split('/').pop();
    const mark = (oid) => { for (const o of state.objects) if (o.id === oid || o.parent === oid) { if (!o.deleted) { o.deleted = true; mark(o.id); } } };
    if (!state.objects.some((o) => o.id === id)) { const e = new Error('Object does not exist'); e.response = { data: { error: { message: 'Object does not exist' } } }; throw e; }
    mark(id);
    return { data: { success: true } };
  };

  axios.get = async (url, opts = {}) => {
    state.gets.push({ url, params: opts.params });
    // the Pixels an ad account lists (`pixels`: ids; `pixelsFail` makes the lookup itself error)
    if (url.endsWith('/adspixels')) {
      if (state.pixelsFail) { const err = new Error('Meta unavailable'); err.response = { status: 503, data: { error: { message: 'Meta unavailable' } } }; throw err; }
      return { data: { data: state.pixels.map((id) => ({ id, name: `Pixel ${id}` })) } };
    }
    if (url.endsWith('/event_last_fired_time')) {
      if (state.eventCheckFails) { const err = new Error('Meta unavailable'); err.response = { data: { error: { message: 'Meta unavailable' } } }; throw err; }
      // `lastFiredEdgeFails`: this one edge answers error 100 (as some real Pixels do) while the Pixel's stats still work
      if (state.lastFiredEdgeFails) { const err = new Error('Request failed with status code 400'); err.response = { status: 400, data: { error: { code: 100, message: 'Invalid parameter' } } }; throw err; }
      // Like Meta: the Pixel only knows events by their standard names (Lead, Purchase ...); the optimization enum spelling (LEAD) is an invalid parameter (100).
      const known = { LEAD: 'Lead', CONTACT: 'Contact', SCHEDULE: 'Schedule', SUBMIT_APPLICATION: 'SubmitApplication', COMPLETE_REGISTRATION: 'CompleteRegistration', PURCHASE: 'Purchase', PageView: 'PageView' };
      if (!Object.values(known).includes(opts.params?.event)) { const err = new Error('Request failed with status code 400'); err.response = { status: 400, data: { error: { code: 100, message: 'Invalid parameter' } } }; throw err; }
      const fired = state.firedEvents === null || state.firedEvents.map((e) => known[e] || e).includes(opts.params?.event);
      return { data: { data: fired ? [{ event: opts.params?.event, last_fired_time: new Date().toISOString() }] : [] } };
    }
    if (url.endsWith('/stats') && opts.params?.aggregation === 'event') {
      if (state.eventCheckFails || state.eventStatsFail) { const err = new Error('Meta unavailable'); err.response = { status: 500, data: { error: { code: 2 } } }; throw err; }
      const names = state.firedEvents === null ? ['Lead', 'Contact', 'Schedule', 'Purchase', 'PageView'] : state.firedEvents.map((e) => ({ LEAD: 'Lead', CONTACT: 'Contact', SCHEDULE: 'Schedule', PURCHASE: 'Purchase' }[e] || e));
      return { data: { data: names.length ? [{ aggregation: 'event', start_time: '2026-12-14T10:00:00+0000', data: names.map((value) => ({ value, count: '3' })) }] : [] } };
    }
    if (url.endsWith('/stats')) {
      if (state.statsFails) { const err = new Error('Meta unavailable'); err.response = { data: { error: { message: 'Meta unavailable' } } }; throw err; }
      const rows = Object.entries(state.pixelHosts || {}).map(([value, count]) => ({ value, count: String(Math.ceil(count / 2)) }));
      return { data: { data: rows.length ? [{ aggregation: 'host', start_time: '2026-12-10T10:00:00+0000', data: rows }, { aggregation: 'host', start_time: '2026-12-10T11:00:00+0000', data: rows }] : [] } };
    }
    if (url.endsWith('/search') && opts.params?.type === 'adlocale') {
      if (state.localeFails) { const err = new Error('Meta unavailable'); err.response = { data: { error: { message: 'Meta unavailable' } } }; throw err; }
      return { data: { data: (state.locales || LOCALES)[opts.params.q] || [] } };
    }
    if (url.endsWith('/promote_pages')) return { data: { data: (state.eligiblePages || []).map((id) => ({ id })) } };
    // A campaign's children read back without a name filter (the live sandbox check).
    const kids = url.match(/\/((?:campaigns|adsets)-\d+)\/(adsets|ads)$/);
    if (kids && !opts.params?.filtering) { const campaignKids = (id) => state.objects.filter((o) => !o.deleted && o.parent === id).map((o) => o.id); const ids = kids[2] === 'adsets' ? campaignKids(kids[1]) : campaignKids(kids[1]).flatMap(campaignKids); return { data: { data: state.objects.filter((o) => ids.includes(o.id)).map((o) => ({ id: o.id, name: o.name, status: o.status })) } }; }
    const m = url.match(/\/([^/]+)\/(campaigns|adsets|ads|adcreatives)$/);
    if (m) {
      const kind = m[2];
      const wanted = opts.params?.filtering ? JSON.parse(opts.params.filtering)[0].value : null;
      return { data: { data: state.objects.filter((o) => o.kind === kind && (!wanted || o.name === wanted) && (kind === 'adcreatives' || kind === 'campaigns' || o.parent === m[1])).map((o) => ({ id: o.id, name: o.name, created_time: o.created_time })) } };
    }
    if (/\/(act_\w+|biz1|cat[\w-]*|set[\w-]*)(\/(owned_product_catalogs|client_product_catalogs|product_sets))?$/.test(url) && (opts.params?.fields || '').match(/business|product_count/)) {
      if (state.catalogFails) { const err = new Error('Meta unavailable'); err.response = { data: { error: { message: 'Meta unavailable' } } }; throw err; }
      const cats = state.catalogs || [];
      if (/\/act_\w+$/.test(url)) return { data: { id: "act", business: cats.length ? { id: 'biz1' } : undefined } };
      if (/\/owned_product_catalogs$/.test(url)) return { data: { data: cats.map((c) => ({ id: c.id, name: c.name, vertical: c.vertical, product_count: c.sets.reduce((n, x) => Math.max(n, x.count), 0) })) } };
      if (/\/client_product_catalogs$/.test(url)) return { data: { data: [] } };
      const setsOf = url.match(/\/([\w-]+)\/product_sets$/);
      if (setsOf) return { data: { data: (cats.find((c) => c.id === setsOf[1])?.sets || []).map((x) => ({ id: x.id, name: x.name, product_count: x.count })) } };
      const one = url.match(/\/([\w-]+)$/)[1];
      for (const c of cats) { const x = c.sets.find((y) => y.id === one); if (x) return { data: { id: x.id, name: x.name, product_count: x.count } }; }
      const e = new Error('Object does not exist'); e.response = { data: { error: { message: 'Unsupported get request' } } }; throw e;
    }
    // The Page's own posts and the Instagram account linked to it (tests set state.fbPosts, state.igPosts, state.instagramId). A single post is read by its id.
    if (state.fbPosts || state.igPosts || state.instagramId) {
      if (/\/published_posts$/.test(url)) { if (state.postsFail) { const err = new Error('Meta unavailable'); err.response = { status: 503, data: { error: { message: 'Meta unavailable' } } }; throw err; } return { data: { data: state.fbPosts || [] } }; }
      if (/\/media$/.test(url)) return { data: { data: state.igPosts || [] } };
      if ((opts.params?.fields || '') === 'instagram_business_account') return { data: { id: 'page', ...(state.instagramId ? { instagram_business_account: { id: state.instagramId } } : {}) } };
      const wanted = url.split('/').pop();
      const hit = [...(state.fbPosts || []), ...(state.igPosts || [])].find((x) => x.id === wanted);
      if (hit) return { data: hit };
      if (/^(?!act_)[A-Za-z0-9]+_\d+$/.test(wanted) || /^\d{4,}$/.test(wanted)) { const e = new Error('Unsupported get request'); e.response = { status: 400, data: { error: { message: 'Unsupported get request' } } }; throw e; }
    }
    const acctRead = url.match(/\/(act_\d+)$/);
    if (acctRead) return { data: { id: acctRead[1], name: 'Fake sandbox account', currency: 'INR', timezone_name: 'Asia/Kolkata', account_status: 1 } };
    // The live sandbox check reads things back: one object by id (`/campaigns-1`), or a campaign's children (`/campaigns-1/adsets`, `/campaigns-1/ads`) without a name filter.
    const one = url.match(/\/((?:campaigns|adsets|ads|adcreatives)-\d+)$/);
    if (one) { const o = state.objects.find((x) => x.id === one[1] && !x.deleted); if (!o) { const e = new Error('Unsupported get request'); e.response = { data: { error: { message: 'Object does not exist' } } }; throw e; } return { data: { id: o.id, name: o.name, status: o.status, effective_status: o.status, objective: o.params?.objective } }; }
    if (url.endsWith('/minimum_budgets')) return { data: { data: [{ min_daily_budget_imp: 100, min_daily_budget_high_freq: 100, min_daily_budget_low_freq: 100, min_daily_budget_video_views: 100 }] } };
    return { data: { data: [] } };
  };

  axios.post = async (url, body, opts = {}) => {
    if (latencyMs) await sleep(latencyMs);
    const params = opts.params || {};
    refuseActive(url, body, params);
    const m = url.match(/\/([^/]+)\/(campaigns|adsets|ads|adcreatives)$/);
    if (!m) {
      const n0 = state.posts.length + 1;
      state.posts.push({ kind: 'other', n: n0, url, params, body });
      const plan0 = state.plan && state.plan.at === n0 ? state.plan : null;
      if (plan0?.mode === 'rejected') { const err = new Error('Meta rejected'); err.response = { status: plan0.status, data: { error: { message: 'Meta rejected', code: plan0.code } } }; throw err; }
      if (plan0?.mode === 'never-landed') throw new Error('socket hang up');
      if (url.endsWith('/events')) return { data: { events_received: Array.isArray(body?.data) ? body.data.length : 1, fbtrace_id: 'fake' } };
      return { data: { success: true, id: 'misc' } };
    }
    const kind = m[2];
    // What Meta requires of catalog ads: the campaign names the catalog, the ad set names a product set (of a catalog campaign), the creative names the same product set and uses a template.
    if (kind === 'adsets' && params.promoted_object && JSON.parse(params.promoted_object).product_set_id) {
      const camp = state.objects.find((o) => o.id === String(params.campaign_id));
      if (!camp || !camp.params.promoted_object || !JSON.parse(camp.params.promoted_object).product_catalog_id) { const e = new Error('product_set_id needs a campaign promoting a product catalog'); e.response = { status: 400, data: { error: { message: 'product_set_id needs a campaign promoting a product catalog' } } }; throw e; }
    }
    if (kind === 'adcreatives' && params.product_set_id) {
      const spec = JSON.parse(params.object_story_spec || '{}'); const t = spec.template_data;
      if (!t || !t.link || !t.call_to_action || t.multi_share_end_card === undefined) { const e = new Error('template_data needs link, call_to_action and multi_share_end_card'); e.response = { status: 400, data: { error: { message: 'template_data needs link, call_to_action and multi_share_end_card' } } }; throw e; }
    }
    if (kind === 'adcreatives' && (params.object_story_id || params.source_instagram_media_id)) {
      const refuse = (message) => { const err = new Error(message); err.response = { status: 400, data: { error: { message } } }; throw err; };
      if (params.object_story_spec) refuse('object_story_spec cannot go with an existing post');
      if (params.source_instagram_media_id && !(params.object_id && params.instagram_user_id)) refuse('an Instagram post needs object_id and instagram_user_id');
      if (params.object_story_id && !/^[A-Za-z0-9]+_\d+$/.test(params.object_story_id)) refuse('object_story_id must be <PAGE_ID>_<POST_ID>');
    }
    if (kind === 'adsets') checkBiddingRules(params);
    if (kind === 'campaigns' && params.bid_strategy) checkBiddingRules({ ...params, __campaignLevel: true });
    const n = state.posts.length + 1;
    state.posts.push({ kind, n, params, url });
    const plan = state.plan && state.plan.at === n ? state.plan : null;
    if (plan?.mode === 'rejected') { const err = new Error('Meta rejected'); err.response = { data: { error: { message: 'Meta rejected' } } }; throw err; }
    if (plan?.mode === 'never-landed') throw new Error('socket hang up');
    const parent = kind === 'adsets' ? String(params.campaign_id) : kind === 'ads' ? String(params.adset_id) : null;
    const obj = { kind, id: `${kind}-${++state.seq}`, name: params.name, parent, status: params.status, created_time: new Date().toISOString(), params };
    state.objects.push(obj);
    if (plan?.mode === 'lost-response') throw new Error('socket hang up');
    return { data: { id: obj.id } };
  };

  return {
    state,
    failAt: (at, mode) => { state.plan = { at, mode }; },
    clearFailure: () => { state.plan = null; },
    // Everything created so far is paused, and nothing was ever asked to be active (the fake would have thrown).
    assertAllPaused: () => {
      const bad = state.objects.filter((o) => !o.deleted && String(o.status || '').toUpperCase() !== 'PAUSED' && o.kind !== 'adcreatives');
      if (bad.length) throw new Error(`SPEND SAFETY: ${bad.length} object(s) on the fake Meta are not PAUSED: ${bad.map((o) => `${o.kind}:${o.status}`).join(', ')}`);
    },
    count: (kind) => state.objects.filter((o) => o.kind === kind).length,
    counts: () => Object.fromEntries(['campaigns', 'adsets', 'adcreatives', 'ads'].map((k) => [k, state.objects.filter((o) => o.kind === k).length])),
    live: (kind) => state.objects.filter((o) => o.kind === kind && !o.deleted).length,
    // pretend time has passed for what already exists (so adoption's "created since the attempt began" logic sees it)
    ageObjects: (ms) => { for (const o of state.objects) o.created_time = new Date(Date.now() - ms).toISOString(); },
    restore: () => { axios.get = origGet; axios.post = origPost; axios.delete = origDelete; },
  };
};

module.exports = { create };
