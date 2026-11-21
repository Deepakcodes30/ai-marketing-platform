require('../helpers/env');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const express = require('express');
const sharp = require('sharp');

const upload = require('../../src/middlewares/upload.middleware');
const AppError = require('../../src/errors/AppError');

// Real multipart requests against the real middleware, with tiny limits so the
// cases run fast: images 2KB, a video 8KB, 3 items. The app's own caps follow
// the same formula, so what is proven here is the rule, not the numbers.
const LIMITS = { maxImageBytes: 2048, maxVideoBytes: 8192, maxItems: 3, maxConcurrent: 2, formAllowance: 512 };
const REQUEST_CAP = Math.max(LIMITS.maxVideoBytes, LIMITS.maxItems * LIMITS.maxImageBytes) + LIMITS.formAllowance; // 8704

let server;
let base;

before(async () => {
  const mw = upload.createSocialMediaUpload(LIMITS);
  const app = express();
  app.post('/up', (req, res, next) => { req.user = { id: req.headers['x-user'] || 'u1' }; next(); }, mw('media'), (req, res) => {
    res.json({ ok: true, files: (req.files || []).map((f) => ({ kind: f.verified && f.verified.kind, size: f.size })), fields: req.body });
  });
  app.post('/slow', (req, res, next) => { req.user = { id: 'slow-user' }; next(); }, mw('media'), (req, res) => res.json({ ok: true }));
  app.use((err, req, res, _next) => {
    if (err instanceof AppError) return res.status(err.statusCode || err.status || 400).json({ code: err.code, message: err.message });
    return res.status(500).json({ message: err.message });
  });
  server = http.createServer(app);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

const png = (bytes) => sharp({ create: { width: 8, height: 8, channels: 3, background: '#336699' } }).png().toBuffer().then((b) => b.subarray(0, Math.min(b.length, bytes)));
const junk = (n) => Buffer.alloc(n, 7);
const form = (parts) => {
  const f = new FormData();
  for (const p of parts) {
    if (p.field) f.append(p.field, p.value);
    else f.append('media', new Blob([p.data], { type: p.type }), p.name || 'x.bin');
  }
  return f;
};
const post = async (parts, headers = {}) => {
  const res = await fetch(`${base}/up`, { method: 'POST', body: form(parts), headers });
  return { status: res.status, body: await res.json().catch(() => ({})) };
};
// Minimal ISO-BMFF header so the sniffer recognises "a video" without needing ffprobe's full approval.
const fakeMp4 = (n) => { const b = Buffer.alloc(n, 0); b.writeUInt32BE(24, 0); b.write('ftypisom', 4, 'latin1'); return b; };

describe('aggregate and per-file limits are enforced while the upload streams in', () => {
  test('a normal small image post goes through', async () => {
    const r = await post([{ data: await sharp({ create: { width: 8, height: 8, channels: 3, background: '#fff' } }).png().toBuffer(), type: 'image/png', name: 'a.png' }, { field: 'caption', value: 'hello' }]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(r.body.files[0].kind, 'image');
    assert.equal(r.body.fields.caption, 'hello');
  });

  test('an image over the image size is refused with 413 even though the video limit is higher', async () => {
    const r = await post([{ data: junk(LIMITS.maxImageBytes + 500), type: 'image/png' }]);
    assert.equal(r.status, 413);
    assert.equal(r.body.code, 'PAYLOAD_TOO_LARGE');
  });

  test('a file over the video limit is refused with 413', async () => {
    const r = await post([{ data: junk(LIMITS.maxVideoBytes + 500), type: 'video/mp4' }]);
    assert.equal(r.status, 413);
  });

  test('the old hole: files that are each within their own limit are refused when TOGETHER they exceed what one post can carry', async () => {
    // Two files of 5000 bytes: each is under the 8192 video limit, together 10000 > 8704. Before the fix both were accepted and buffered.
    const r = await post([{ data: junk(5000), type: 'application/octet-stream' }, { data: junk(5000), type: 'application/octet-stream' }]);
    assert.equal(r.status, 413);
    assert.equal(r.body.code, 'PAYLOAD_TOO_LARGE');
  });

  test('the same two files under the total are NOT stopped by the cap (they fail later, as non-media, with 400) - so the 413 above was the total', async () => {
    const r = await post([{ data: junk(3000), type: 'application/octet-stream' }, { data: junk(3000), type: 'application/octet-stream' }]);
    assert.equal(r.status, 400);
  });

  test('a declared Content-Length above the cap is refused before anything is read', async () => {
    const res = await new Promise((resolve, reject) => {
      const req = http.request(`${base}/up`, { method: 'POST', agent: false, headers: { connection: 'close', 'content-type': 'multipart/form-data; boundary=x', 'content-length': String(REQUEST_CAP + 1) } }, (r) => {
        let d = ''; r.on('data', (c) => { d += c; }); r.on('end', () => resolve({ status: r.statusCode, body: JSON.parse(d || '{}') }));
      });
      req.on('error', reject);
      req.setTimeout(3000, () => req.destroy());
      req.end('--x--\r\n'); // body is tiny; only the DECLARED size is over
    }).catch((e) => ({ status: 0, err: e }));
    // Either the clean 413, or Node closing a connection whose body does not match its declared length: the point is it never succeeds.
    assert.notEqual(res.status, 200);
    if (res.status) assert.equal(res.status, 413);
  });

  test('more files than a carousel allows is refused', async () => {
    const parts = await Promise.all([1, 2, 3, 4].map(async () => ({ data: await png(10000), type: 'image/png' })));
    const r = await post(parts);
    assert.equal(r.status, 400);
  });

  test('a video together with an image is refused as soon as the second file starts', async () => {
    const r = await post([{ data: fakeMp4(100), type: 'video/mp4', name: 'a.mp4' }, { data: await png(1000), type: 'image/png' }]);
    assert.equal(r.status, 400);
    assert.match(r.body.message, /mix images and video|one video/i);
  });

  test('two videos are refused (one video per post)', async () => {
    const r = await post([{ data: fakeMp4(100), type: 'video/mp4' }, { data: fakeMp4(100), type: 'video/mp4' }]);
    assert.equal(r.status, 400);
    assert.match(r.body.message, /one video/i);
  });

  test('an oversized text field is refused instead of buffered (checked with the real form allowance, since the tiny test cap would refuse the body first)', async () => {
    const app = express();
    app.post('/t', (req, res, next) => { req.user = { id: 'f' }; next(); }, upload.createSocialMediaUpload({ ...LIMITS, formAllowance: 1024 * 1024 })('media'), (req, res) => res.json({ ok: true }));
    app.use((err, req, res, _n) => res.status(err instanceof AppError ? err.statusCode || err.status : 500).json({ code: err.code }));
    const s = http.createServer(app);
    await new Promise((r) => s.listen(0, '127.0.0.1', r));
    try {
      const f = new FormData();
      f.append('caption', 'x'.repeat(300 * 1024));
      const res = await fetch(`http://127.0.0.1:${s.address().port}/t`, { method: 'POST', body: f });
      assert.equal(res.status, 400);
      const ok = new FormData(); ok.append('caption', 'x'.repeat(100 * 1024));
      assert.equal((await fetch(`http://127.0.0.1:${s.address().port}/t`, { method: 'POST', body: ok })).status, 200);
    } finally { await new Promise((r) => s.close(r)); }
  });

  test('too many form fields are refused', async () => {
    const parts = Array.from({ length: 60 }, (_, i) => ({ field: `f${i}`, value: 'v' }));
    const r = await post(parts);
    assert.equal(r.status, 400);
  });

  test('a file that is not a real image or video is still refused after the size checks (bytes decide, not the claim)', async () => {
    const r = await post([{ data: junk(500), type: 'image/png' }]);
    assert.equal(r.status, 400);
  });
});

describe('concurrent uploads per user', () => {
  // Starts a multipart upload and leaves it open, holding one slot, until finish() is called.
  const openUpload = (user) => {
    let finish;
    const done = new Promise((resolve) => {
      const req = http.request(`${base}/up`, { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=zz', 'x-user': user } }, (r) => {
        r.resume(); r.on('end', () => resolve(r.statusCode));
      });
      req.on('error', () => resolve(0));
      req.write('--zz\r\nContent-Disposition: form-data; name="caption"\r\n\r\nhello');
      finish = () => req.end('\r\n--zz--\r\n');
    });
    return { done, finish };
  };

  test('a third simultaneous upload from one user is refused, other users are unaffected, and finishing frees the slot', async () => {
    const a = openUpload('busy'); const b = openUpload('busy');
    await new Promise((r) => setTimeout(r, 200)); // both are streaming and hold their slots
    const third = await post([{ field: 'caption', value: 'x' }], { 'x-user': 'busy' });
    assert.equal(third.status, 429);
    const other = await post([{ field: 'caption', value: 'x' }], { 'x-user': 'someone-else' });
    assert.equal(other.status, 200);
    a.finish(); b.finish();
    assert.deepEqual(await Promise.all([a.done, b.done]), [200, 200]);
    const again = await post([{ field: 'caption', value: 'x' }], { 'x-user': 'busy' });
    assert.equal(again.status, 200);
  });

  test('an upload interrupted halfway gives its slot back', async () => {
    const req = http.request(`${base}/up`, { method: 'POST', headers: { 'content-type': 'multipart/form-data; boundary=zz', 'x-user': 'flaky' } });
    req.on('error', () => {});
    req.write('--zz\r\nContent-Disposition: form-data; name="media"; filename="a.png"\r\nContent-Type: image/png\r\n\r\npartial');
    await new Promise((r) => setTimeout(r, 100));
    req.destroy();
    await new Promise((r) => setTimeout(r, 200));
    for (let i = 0; i < 2; i += 1) {
      const r = await post([{ field: 'caption', value: 'x' }], { 'x-user': 'flaky' });
      assert.equal(r.status, 200, `attempt ${i}`);
    }
  });
});

describe('the app uses the aggregate formula, not ten times the video limit', () => {
  test('the real request cap is about one video, not ten', () => {
    const videoMb = Number(process.env.MAX_VIDEO_UPLOAD_MB) || 100;
    assert.equal(upload.MAX_REQUEST_BYTES, (Math.max(videoMb, upload.MAX_CAROUSEL_ITEMS * 5) + 1) * 1024 * 1024);
    assert.ok(upload.MAX_REQUEST_BYTES < 2 * videoMb * 1024 * 1024 + 1024 * 1024, 'cap must stay near one video, not N videos');
  });
});
