// A small stand-in for the parts of Google's APIs the platform reads: the OAuth token exchange and Google Ads search (GAQL). Tests state what Google reports for each ad id
// over a date range, and what the platform asked is recorded so a test can check the exact query.
const axios = require('axios');

const create = () => {
  const state = { queries: [], ads: {}, failFor: new Set(), campaignDaily: [], failDaily: false };
  const origPost = axios.post;
  axios.post = async (url, body, opts = {}) => {
    if (String(url).includes('oauth2.googleapis.com/token')) return { data: { access_token: 'fake-google-token' } };
    if (String(url).endsWith('googleAds:search')) {
      const query = body?.query || '';
      state.queries.push(query);
      if (/FROM campaign WHERE segments\.date BETWEEN/.test(query)) {
        if (state.failDaily) { const err = new Error('Google is down'); err.response = { data: { error: { message: 'Google is down' } } }; throw err; }
        const [, since, until] = query.match(/BETWEEN '([\d-]+)' AND '([\d-]+)'/);
        return { data: { results: state.campaignDaily.filter((d) => d.date >= since && d.date <= until).map((d) => ({ campaign: { id: String(d.googleCampaignId) }, segments: { date: d.date }, metrics: { costMicros: String(Math.round((d.spend || 0) * 1e6)), impressions: String(d.impressions || 0), clicks: String(d.clicks || 0), conversions: String(d.conversions || 0), conversionsValue: String(d.revenue || 0) } })) } };
      }
      const ids = ((query.match(/ad_group_ad\.ad\.id IN \(([^)]*)\)/) || [])[1] || '').split(',').map((x) => x.trim()).filter(Boolean);
      if (ids.some((id) => state.failFor.has(id))) { const err = new Error('Google is down'); err.response = { data: { error: { message: 'Google is down' } } }; throw err; }
      const results = [];
      for (const id of ids) {
        const d = state.ads[id];
        if (!d) continue;
        // spread across two days so summing is exercised
        for (const part of [0.4, 0.6]) results.push({ adGroupAd: { ad: { id } }, metrics: { impressions: String(Math.round(d.impressions * part)), clicks: String(Math.round(d.clicks * part)), costMicros: String(Math.round((d.cost || 10) * 1e6 * part)), conversions: String((d.conversions || 0) * part) } });
      }
      return { data: { results } };
    }
    return origPost(url, body, opts);
  };
  return { state, restore: () => { axios.post = origPost; }, daily: (rows) => { state.campaignDaily = rows; }, report: (googleAdId, d) => { state.ads[String(googleAdId)] = d; }, fail: (googleAdId) => state.failFor.add(String(googleAdId)) };
};

module.exports = { create };
