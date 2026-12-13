// A viewer may look but not change, send or spend. This walks every route that changes something inside a business and calls it as a viewer.
// The checks that sit in front of the real work (plan features, credits, rate limits, body validation) are switched off here, so what is
// tested is the permission check itself: a viewer must get 403, unless the route is listed in VIEWER_MAY with the reason.
require('../helpers/env');
const path = require('path');
const stub = (name, exports) => { const p = require.resolve(path.join('../../src/middlewares', `${name}.middleware`)); require.cache[p] = { id: p, filename: p, loaded: true, exports }; };
const pass = (req, res, next) => next();
stub('validate', () => pass);
stub('requireFeature', Object.assign(() => pass, { any: () => pass }));
stub('creditGate', Object.assign(() => pass, { preflight: () => pass }));
const limiters = require('../../src/middlewares/rateLimiter.middleware');
stub('rateLimiter', new Proxy(limiters, { get: (t, k) => (k in t ? pass : undefined) }));

// File uploads: pretend one small picture arrived, so the permission check (not the missing-file reply) is what is tested.
const upload = require('../../src/middlewares/upload.middleware');
const FILE = { buffer: Buffer.alloc(8), mimetype: 'image/png', originalname: 'a.png', size: 8, fieldname: 'image' };
const fake = () => (req, res, next) => { req.file = FILE; req.files = [FILE]; next(); };
stub('upload', Object.assign({}, upload, { uploadSingle: fake, uploadMultiple: fake }));

const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { listRoutes } = require('../helpers/routes');

// Routes a viewer is allowed to use on purpose.
const VIEWER_MAY = {
  'POST /api/v1/organizations/:organizationId/usage-events': 'records that a page was opened; changes nothing the business owns',
};

// Bulk routes loop over a list in the body, so each gets one empty item: the permission check runs for every item.
const ONE = [{}];
const BODY = { hooks: ONE, captions: ONE, adCopies: ONE, competitors: ONE, personas: ONE, pillars: ONE, entries: ONE, products: ONE };

let srv; let ws; let viewer; let rows;
before(async () => {
  srv = await start(); ws = await h.makeWorkspace(); viewer = await ws.withRole('viewer');
  const routes = listRoutes(srv.app).filter((r) => ['POST', 'PUT', 'PATCH', 'DELETE'].includes(r.method) && r.path.includes('/organizations/:organizationId/'));
  rows = [];
  for (const r of routes) {
    const url = r.path.replace('/api/v1', '').replace(/:organizationId/g, ws.org).replace(/:[A-Za-z]+/g, '1');
    const res = await srv.call(r.method, url, { token: viewer.token, body: ['POST', 'PUT', 'PATCH'].includes(r.method) ? BODY : undefined });
    rows.push({ key: `${r.method} ${r.path}`, status: res.status, code: res.json && res.json.error && res.json.error.code });
  }
});
after(async () => { await srv.close(); await h.sequelize.close(); });

describe('a viewer cannot change, send or spend', () => {
  test('every change inside a business answers a viewer with 403 (or is listed with a reason)', () => {
    const open = rows.filter((r) => r.status !== 403 && !VIEWER_MAY[r.key]);
    assert.equal(open.length, 0, `not blocked for a viewer:\n${open.map((r) => `${r.key} -> ${r.status} ${r.code || ''}`).join('\n')}`);
  });
  test('the allow-list holds only routes that exist', () => { for (const k of Object.keys(VIEWER_MAY)) assert.ok(rows.some((r) => r.key === k), k); });
});
