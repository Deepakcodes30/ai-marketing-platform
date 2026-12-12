// The business website is one setting: saved in Business details or in Brand Setup it lands in both, and Meta and Google read the same one.
const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const pc = require('../../src/services/pageCheck.service');
const bw = require('../../src/services/businessWebsite.service');
const migration = require('../../src/db/migrations/20260101000164-one-business-website');

let srv;
before(async () => { srv = await start(); });
afterEach(() => pc.useProbe(null));
after(async () => { await srv.close(); await h.sequelize.close(); });

const q = async (sql, rep = []) => (await h.sequelize.query(sql, { replacements: rep }))[0];
const orgSite = async (org) => (await q('SELECT website FROM organizations WHERE id = ?', [org]))[0].website;
const brandSite = async (org) => { const r = await q('SELECT website FROM brand_profiles WHERE organization_id = ?', [org]); return r.length ? r[0].website : undefined; };
const saveOrg = (ws, website, token) => srv.call('PATCH', `/organizations/${ws.org}`, { token: token || ws.owner.token, body: { website } });
const saveBrand = (ws, body, token) => srv.call('PUT', `/brand-profile/${ws.org}`, { token: token || ws.owner.token, body });

describe('saving the website in either place saves it in both', () => {
  test('Business details -> Brand Setup', async () => {
    const ws = await h.makeWorkspace();
    await h.row('brand_profiles', { organization_id: ws.org, name: 'Acme', website: 'https://old-site.com' });
    const r = await saveOrg(ws, 'new-site.com');
    assert.equal(r.status, 200);
    assert.equal(await orgSite(ws.org), 'https://new-site.com');
    assert.equal(await brandSite(ws.org), 'https://new-site.com');
  });
  test('Brand Setup -> Business details (and it is set even when the business had none)', async () => {
    const ws = await h.makeWorkspace();
    const r = await saveBrand(ws, { name: 'Acme', website: 'brand-site.com' });
    assert.equal(r.status, 200, JSON.stringify(r.json));
    assert.equal(await brandSite(ws.org), 'https://brand-site.com');
    assert.equal(await orgSite(ws.org), 'https://brand-site.com');
  });
  test('clearing it in one place clears it in both', async () => {
    const ws = await h.makeWorkspace();
    await saveBrand(ws, { name: 'Acme', website: 'brand-site.com' });
    assert.equal((await saveOrg(ws, '')).status, 200);
    assert.ok(!(await orgSite(ws.org))); assert.ok(!(await brandSite(ws.org)));
  });
  test('saving something else leaves the website alone in both places', async () => {
    const ws = await h.makeWorkspace();
    await saveBrand(ws, { name: 'Acme', website: 'brand-site.com' });
    await saveBrand(ws, { name: 'Acme Two' });
    await srv.call('PATCH', `/organizations/${ws.org}`, { token: ws.owner.token, body: { name: 'Renamed' } });
    assert.equal(await orgSite(ws.org), 'https://brand-site.com'); assert.equal(await brandSite(ws.org), 'https://brand-site.com');
  });
  test('saving the business website never creates a Brand Profile on its own', async () => {
    const ws = await h.makeWorkspace();
    await saveOrg(ws, 'solo.com');
    assert.equal(await brandSite(ws.org), undefined);
  });
  test('a viewer cannot change it through either door, and nothing moves', async () => {
    const ws = await h.makeWorkspace();
    await saveOrg(ws, 'keep.com');
    const viewer = await ws.withRole('viewer');
    assert.ok([403, 404].includes((await saveOrg(ws, 'evil.com', viewer.token)).status));
    const vb = await saveBrand(ws, { name: 'Evil Co', website: 'evil.com' }, viewer.token); assert.equal(vb.status, 403, JSON.stringify(vb.json));
    assert.equal(await orgSite(ws.org), 'https://keep.com');
  });
  test("another business's website is never touched", async () => {
    const a = await h.makeWorkspace(); const b = await h.makeWorkspace();
    await saveOrg(b, 'b-site.com'); await h.row('brand_profiles', { organization_id: b.org, name: 'B', website: 'https://b-site.com' });
    await saveBrand(a, { name: 'A', website: 'a-site.com' });
    assert.equal(await orgSite(b.org), 'https://b-site.com'); assert.equal(await brandSite(b.org), 'https://b-site.com');
  });
});

describe('reading the website', () => {
  test('the business one first, then Brand Setup, then nothing', async () => {
    const ws = await h.makeWorkspace({ website: null });
    assert.equal(await bw.forOrganization(ws.org), null);
    await h.row('brand_profiles', { organization_id: ws.org, name: 'A', website: 'https://from-brand.com' });
    assert.equal(await bw.forOrganization(ws.org), 'https://from-brand.com');
    await q("UPDATE organizations SET website = 'https://from-org.com' WHERE id = ?", [ws.org]);
    assert.equal(await bw.forOrganization(ws.org), 'https://from-org.com');
    await q("UPDATE organizations SET website = '   ' WHERE id = ?", [ws.org]);
    assert.equal(await bw.forOrganization(ws.org), 'https://from-brand.com');
  });
  test('a Meta draft whose business has a website only in Brand Setup is no longer "no website to send people to"', async () => {
    const ws = await h.makeWorkspace({ website: null });
    const basics = await h.makeMetaBasics(ws.org, ws.owner.id);
    await h.row('brand_profiles', { organization_id: ws.org, name: 'A', website: 'https://only-in-brand.com' });
    const draft = await h.makeMetaDraft({ org: ws.org, owner: ws.owner, basics, sets: 1, ads: 1, vals: { objective: 'OUTCOME_TRAFFIC' } });
    const r = await srv.call('GET', `/organizations/${ws.org}/campaign-drafts/${draft}/review`, { token: ws.owner.token });
    assert.equal(r.status, 200);
    const landing = r.json.data.scorecard.items.filter((i) => i.area === 'landing');
    assert.ok(!landing.some((i) => i.level === 'block'), JSON.stringify(landing));
    assert.ok(landing.some((i) => i.level === 'pass' && /your website/.test(i.title)));
  });
});

describe('the one-time reconcile of existing rows', () => {
  test('fills the empty side, lets Business details win a disagreement, leaves agreeing rows and businesses without a profile alone', async () => {
    const [onlyOrg, onlyBrand, clash, same, noProfile, neither] = await Promise.all(Array.from({ length: 6 }, () => h.makeWorkspace({ website: null })));
    await q("UPDATE organizations SET website = 'https://only-org.com' WHERE id = ?", [onlyOrg.org]); await h.row('brand_profiles', { organization_id: onlyOrg.org, name: 'a' });
    await h.row('brand_profiles', { organization_id: onlyBrand.org, name: 'b', website: 'https://only-brand.com' });
    await q("UPDATE organizations SET website = 'https://clash-org.com' WHERE id = ?", [clash.org]); await h.row('brand_profiles', { organization_id: clash.org, name: 'c', website: 'https://clash-brand.com' });
    await q("UPDATE organizations SET website = 'https://same.com' WHERE id = ?", [same.org]); await h.row('brand_profiles', { organization_id: same.org, name: 'd', website: 'https://same.com' });
    await q("UPDATE organizations SET website = 'https://no-profile.com' WHERE id = ?", [noProfile.org]);
    await h.row('brand_profiles', { organization_id: neither.org, name: 'e' });
    await migration.up(h.sequelize.getQueryInterface());
    assert.deepEqual([await orgSite(onlyOrg.org), await brandSite(onlyOrg.org)], ['https://only-org.com', 'https://only-org.com']);
    assert.deepEqual([await orgSite(onlyBrand.org), await brandSite(onlyBrand.org)], ['https://only-brand.com', 'https://only-brand.com']);
    assert.deepEqual([await orgSite(clash.org), await brandSite(clash.org)], ['https://clash-org.com', 'https://clash-org.com']);
    assert.deepEqual([await orgSite(same.org), await brandSite(same.org)], ['https://same.com', 'https://same.com']);
    assert.deepEqual([await orgSite(noProfile.org), await brandSite(noProfile.org)], ['https://no-profile.com', undefined]);
    assert.ok(!(await orgSite(neither.org)) && !(await brandSite(neither.org)));
    await migration.up(h.sequelize.getQueryInterface()); // safe to run twice
    assert.equal(await brandSite(clash.org), 'https://clash-org.com');
  });
});
