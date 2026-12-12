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
const create = ({ eligiblePages = null, latencyMs = 0, firedEvents = null, eventCheckFails = false, pixelHosts = null, statsFails = false } = {}) => {
  const state = { objects: [], posts: [], gets: [], plan: null, seq: 0, eligiblePages, firedEvents, eventCheckFails, pixelHosts, statsFails };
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
    if (url.endsWith('/event_last_fired_time')) {
      if (state.eventCheckFails) { const err = new Error('Meta unavailable'); err.response = { data: { error: { message: 'Meta unavailable' } } }; throw err; }
      const fired = state.firedEvents === null || state.firedEvents.includes(opts.params?.event);
      return { data: { data: fired ? [{ event: opts.params?.event, last_fired_time: new Date().toISOString() }] : [] } };
    }
    if (url.endsWith('/stats')) {
      if (state.statsFails) { const err = new Error('Meta unavailable'); err.response = { data: { error: { message: 'Meta unavailable' } } }; throw err; }
      const rows = Object.entries(state.pixelHosts || {}).map(([value, count]) => ({ value, count: String(Math.ceil(count / 2)) }));
      return { data: { data: rows.length ? [{ aggregation: 'host', start_time: '2026-12-10T10:00:00+0000', data: rows }, { aggregation: 'host', start_time: '2026-12-10T11:00:00+0000', data: rows }] : [] } };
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
