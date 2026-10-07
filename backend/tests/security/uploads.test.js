require('../helpers/env');
const express = require('express');
const sharp = require('sharp');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { uploadSingle } = require('../../src/middlewares/upload.middleware');
const { sniffAudio } = require('../../src/utils/audioSniff.util');
const { randomFilenameToken } = require('../../src/utils/randomFilename.util');

let server; let base; let received;
before(async () => {
  const app = express();
  app.post('/up', uploadSingle('file'), (req, res) => { received = req.file; res.json({ ok: true, size: req.file?.size }); });
  app.use((err, req, res, next) => res.status(err.statusCode || err.status || 500).json({ error: err.message })); // eslint-disable-line no-unused-vars
  await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
  base = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((r) => server.close(r)));

const send = async (bytes, { type = 'image/png', name = 'x.png' } = {}) => {
  received = null;
  const fd = new FormData();
  fd.append('file', new Blob([bytes], { type }), name);
  const res = await fetch(`${base}/up`, { method: 'POST', body: fd });
  return { status: res.status, body: await res.json() };
};
let png; let jpeg; let webp;
before(async () => {
  const img = sharp({ create: { width: 20, height: 20, channels: 3, background: '#f00' } });
  png = await img.clone().png().toBuffer(); jpeg = await img.clone().jpeg().toBuffer(); webp = await img.clone().webp().toBuffer();
});

describe('image uploads', () => {
  test('real PNG, JPEG and WEBP are accepted', async () => {
    assert.equal((await send(png)).status, 200);
    assert.equal((await send(jpeg, { type: 'image/jpeg', name: 'a.jpg' })).status, 200);
    assert.equal((await send(webp, { type: 'image/webp', name: 'a.webp' })).status, 200);
  });
  test('HTML renamed and labelled as a PNG is refused', async () => assert.equal((await send(Buffer.from('<html><script>alert(1)</script></html>'))).status, 400));
  test('a script labelled as a JPEG is refused', async () => assert.equal((await send(Buffer.from('#!/bin/sh\nrm -rf /'), { type: 'image/jpeg', name: 'a.jpg' })).status, 400));
  test('random bytes are refused', async () => assert.equal((await send(Buffer.from(Array.from({ length: 500 }, (_, i) => (i * 37) % 256)))).status, 400));
  test('a truncated image is refused', async () => assert.equal((await send(png.subarray(0, 20))).status, 400));
  test('an empty file is refused', async () => assert.equal((await send(Buffer.alloc(0))).status, 400));
  test('SVG is refused even when it claims to be a PNG (SVG can carry script)', async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script><rect width="10" height="10"/></svg>');
    assert.equal((await send(svg)).status, 400, 'an SVG got through as an image');
  });
  test('SVG with its honest content type is refused', async () => assert.equal((await send(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), { type: 'image/svg+xml', name: 'a.svg' })).status, 400));
  test('a GIF is refused (only PNG, JPEG, WEBP are allowed)', async () => {
    const gif = await sharp({ create: { width: 5, height: 5, channels: 3, background: '#0f0' } }).gif().toBuffer();
    assert.equal((await send(gif, { type: 'image/png' })).status, 400, 'a GIF got through labelled as PNG');
    assert.equal((await send(gif, { type: 'image/gif', name: 'a.gif' })).status, 400);
  });
  test('a PDF is refused', async () => assert.equal((await send(Buffer.from('%PDF-1.4\n%%EOF'), { type: 'application/pdf', name: 'a.pdf' })).status, 400));
  test('over 5 MB is refused', async () => assert.equal((await send(Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024 + 1)]))).status, 400));
  test('exactly under 5 MB is fine for the size limit', async () => assert.equal((await send(Buffer.concat([png, Buffer.alloc(1024 * 1024)]))).status, 200));
  test('a hostile filename does not matter: the file is only held in memory', async () => {
    const r = await send(png, { name: '../../etc/passwd.png' });
    assert.equal(r.status, 200);
    assert.ok(Buffer.isBuffer(received.buffer));
    assert.equal(received.path, undefined, 'nothing is written to disk by the middleware');
  });
  test('no file at all passes through to the handler (the handler decides if one is required)', async () => {
    received = null;
    const res = await fetch(`${base}/up`, { method: 'POST', body: new FormData() });
    assert.equal(res.status, 200);
  });
});

describe('audio sniffing and filenames', () => {
  const pad = (s) => Buffer.concat([Buffer.from(s, 'latin1'), Buffer.alloc(32)]);
  test('real audio signatures are recognised and the extension is chosen by us', () => {
    assert.equal(sniffAudio(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WAVE'), Buffer.alloc(20)])).ext, '.wav');
    assert.equal(sniffAudio(pad('OggS')).ext, '.ogg');
    assert.equal(sniffAudio(pad('fLaC')).ext, '.flac');
    assert.equal(sniffAudio(pad('ID3')).ext, '.mp3');
  });
  test('playlists, scripts, HTML, SVG, images and text are never audio', () => {
    for (const s of ['#EXTM3U\n#EXT-X-VERSION:3\n', '#!/bin/sh\necho hi\n', '<html><body>hi</body></html>', '<svg xmlns="x"></svg>', 'ffconcat version 1.0\nfile x', 'GIF89a......', '\x89PNG\r\n\x1a\n....']) {
      assert.equal(sniffAudio(Buffer.from(s.padEnd(40, ' '), 'latin1')), null, s);
    }
  });
  test('too short, empty and non-buffer input are not audio and never throw', () => {
    for (const v of [Buffer.alloc(0), Buffer.from('OggS'), null, undefined, 'OggS........', 42]) assert.equal(sniffAudio(v), null);
  });
  test('an MP4 with a non-audio brand is refused', () => assert.equal(sniffAudio(Buffer.concat([Buffer.alloc(4), Buffer.from('ftypqt  '), Buffer.alloc(20)])), null));
  test('stored filenames are unguessable: 128 bits, never repeated', () => {
    const seen = new Set(Array.from({ length: 2000 }, randomFilenameToken));
    assert.equal(seen.size, 2000);
    for (const t of seen) assert.match(t, /^[0-9a-f]{32}$/);
  });
});
