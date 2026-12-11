require('../helpers/env');
const express = require('express');
const sharp = require('sharp');
const { execFileSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { test, describe, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { uploadSocialMedia } = require('../../src/middlewares/upload.middleware');
const { sniffVideo } = require('../../src/utils/videoSniff.util');
const { evaluateProbe, parseRate } = require('../../src/services/videoValidation.service');
const { _internal } = require('../../src/services/mediaSandbox.service');

const hasFfmpeg = (() => { try { execFileSync('ffmpeg', ['-version'], { stdio: 'ignore' }); return true; } catch { return false; } })();

const LIMITS = { maxVideoSeconds: 900, maxVideoWidth: 4096, maxVideoHeight: 4096, maxVideoPixels: 4096 * 2304, maxVideoFps: 60 };
const goodStream = (over = {}) => ({ codec_type: 'video', codec_name: 'h264', width: 1080, height: 1920, avg_frame_rate: '30/1', r_frame_rate: '30/1', ...over });
const probe = (over = {}, streams = [goodStream()], format = {}) => ({ format: { format_name: 'mov,mp4,m4a,3gp,3g2,mj2', duration: '10.0', ...format }, streams, ...over });
const mp4 = { container: 'mp4' };
const rejects = (info, sniffed, re) => assert.throws(() => evaluateProbe(info, sniffed, LIMITS), (e) => e.statusCode === 400 && re.test(e.message), `expected ${re}`);

describe('container detection (bytes, not MIME or filename)', () => {
  const ftyp = (brand) => Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftyp'), Buffer.from(brand, 'latin1'), Buffer.alloc(32)]);
  test('MP4, QuickTime and WebM are recognised and the extension/MIME are chosen by us', () => {
    assert.deepEqual([sniffVideo(ftyp('isom')).ext, sniffVideo(ftyp('isom')).mime], ['mp4', 'video/mp4']);
    assert.equal(sniffVideo(ftyp('qt  ')).mime, 'video/quicktime');
    const webm = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x84]), Buffer.from('webm'), Buffer.alloc(40)]);
    assert.equal(sniffVideo(webm).ffmpegFormat, 'matroska');
  });
  test('general Matroska, audio-only and image brands, playlists, scripts, HTML and tiny input are not videos', () => {
    const mkv = Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x9f, 0x42, 0x82, 0x88]), Buffer.from('matroska'), Buffer.alloc(40)]);
    assert.equal(sniffVideo(mkv), null);
    for (const b of ['M4A ', 'heic', 'avif', 'XXXX']) assert.equal(sniffVideo(ftyp(b)), null, b);
    for (const s of ['#EXTM3U\n#EXT-X-VERSION:3\n', 'ffconcat version 1.0\nfile x', '<html><script>1</script></html>', '#!/bin/sh\necho hi']) assert.equal(sniffVideo(Buffer.from(s.padEnd(40), 'latin1')), null, s);
    for (const v of [Buffer.alloc(0), Buffer.from('ftyp'), null, undefined, 'ftypisom', 7]) assert.equal(sniffVideo(v), null);
  });
  test('an absurd ftyp box size is refused', () => {
    const bad = ftyp('isom'); bad.writeUInt32BE(0x7fffffff, 0);
    assert.equal(sniffVideo(bad), null);
  });
});

describe('ffprobe rules (pure)', () => {
  test('a normal phone video passes and reports what it found', () => {
    const r = evaluateProbe(probe(), mp4, LIMITS);
    assert.deepEqual([r.width, r.height, r.fps, r.videoCodec], [1080, 1920, 30, 'h264']);
  });
  test('the container ffprobe reports must match the sniffed one', () => rejects(probe({}, undefined, { format_name: 'matroska,webm' }), mp4, /genuine video/));
  test('video codec allowlist, per container', () => {
    rejects(probe({}, [goodStream({ codec_name: 'mpeg4' })]), mp4, /codec/);
    rejects(probe({}, [goodStream({ codec_name: 'vp9' })]), mp4, /codec/);
    rejects(probe({ format: { format_name: 'matroska,webm', duration: '5' } }, [goodStream({ codec_name: 'h264' })]), { container: 'webm' }, /codec/);
    assert.ok(evaluateProbe(probe({ format: { format_name: 'matroska,webm', duration: '5' } }, [goodStream({ codec_name: 'vp9' })]), { container: 'webm' }, LIMITS));
  });
  test('audio codec allowlist', () => rejects(probe({}, [goodStream(), { codec_type: 'audio', codec_name: 'wmav2' }]), mp4, /audio/));
  test('no video track, cover-art-only, and more than one video track are refused', () => {
    rejects(probe({}, [{ codec_type: 'audio', codec_name: 'aac' }]), mp4, /no video/);
    rejects(probe({}, [goodStream({ disposition: { attached_pic: 1 } })]), mp4, /no video/);
    rejects(probe({}, [goodStream(), goodStream()]), mp4, /more than one video/);
  });
  test('too many tracks is refused, but ordinary extra data tracks are fine', () => {
    rejects(probe({}, [goodStream(), ...Array.from({ length: 8 }, () => ({ codec_type: 'data' }))]), mp4, /too many/);
    assert.ok(evaluateProbe(probe({}, [goodStream(), { codec_type: 'audio', codec_name: 'aac' }, { codec_type: 'data' }, { codec_type: 'data' }]), mp4, LIMITS));
  });
  test('duration limit and unknown duration', () => {
    rejects(probe({}, undefined, { duration: '901' }), mp4, /at most 15 minutes/);
    assert.ok(evaluateProbe(probe({}, undefined, { duration: '900' }), mp4, LIMITS));
    for (const d of ['N/A', undefined, '0', '0.01', 'abc']) rejects(probe({}, undefined, { duration: d }), mp4, /too short|determined/);
  });
  test('resolution limits: width, height, pixel count, and degenerate sizes', () => {
    rejects(probe({}, [goodStream({ width: 5000, height: 100 })]), mp4, /larger than/);
    rejects(probe({}, [goodStream({ width: 100, height: 5000 })]), mp4, /larger than/);
    rejects(probe({}, [goodStream({ width: 4096, height: 4096 })]), mp4, /larger than/);
    rejects(probe({}, [goodStream({ width: 8, height: 8 })]), mp4, /invalid size/);
    rejects(probe({}, [goodStream({ width: undefined })]), mp4, /invalid size/);
    assert.ok(evaluateProbe(probe({}, [goodStream({ width: 3840, height: 2160 })]), mp4, LIMITS));
  });
  test('frame-rate limit, VFR fallback and unknown rate', () => {
    rejects(probe({}, [goodStream({ avg_frame_rate: '120/1' })]), mp4, /120 frames/);
    assert.ok(evaluateProbe(probe({}, [goodStream({ avg_frame_rate: '60/1' })]), mp4, LIMITS));
    assert.equal(evaluateProbe(probe({}, [goodStream({ avg_frame_rate: '0/0', r_frame_rate: '30000/1001' })]), mp4, LIMITS).fps, 29.97);
    rejects(probe({}, [goodStream({ avg_frame_rate: '0/0', r_frame_rate: '0/0' })]), mp4, /frame rate/);
    // a variable-rate file with an inflated base rate is judged by its average
    assert.ok(evaluateProbe(probe({}, [goodStream({ avg_frame_rate: '30/1', r_frame_rate: '90000/1' })]), mp4, LIMITS));
  });
  test('parseRate never throws on junk', () => { for (const v of [undefined, null, '', 'x', '1/0', '-5/1', {}]) assert.equal(parseRate(v), null); });
});

describe('ffprobe runs inside the sandbox', () => {
  test('the plan scrubs the environment and restricts protocols to file', () => {
    process.env.SECRET_FOR_TEST = 'hunter2';
    const plan = _internal.buildPlan('ffprobe', ['-v', 'error', '/x']);
    assert.equal(plan.options.env.SECRET_FOR_TEST, undefined);
    const i = plan.args.indexOf('-protocol_whitelist');
    assert.ok(i > 0 && plan.args[i + 1] === 'file');
    assert.ok(plan.options.timeout > 0 && plan.options.cwd === os.tmpdir());
    delete process.env.SECRET_FOR_TEST;
  });
});

describe('probe invocation', () => {
  test('the demuxer is forced to the sniffed container and the file is a private, server-named path', async () => {
    const sandbox = require('../../src/services/mediaSandbox.service');
    const realRun = sandbox.runFfprobe; let seen;
    sandbox.runFfprobe = async (args) => { seen = args; return { stdout: JSON.stringify(probe()) }; };
    const vPath = require.resolve('../../src/services/videoValidation.service');
    delete require.cache[vPath];
    try {
      const { probeVideo } = require('../../src/services/videoValidation.service');
      await probeVideo(Buffer.from('x'), { container: 'mp4', ext: 'mp4', ffmpegFormat: 'mp4' });
      assert.equal(seen[seen.indexOf('-f') + 1], 'mp4');
      const input = seen[seen.length - 1];
      assert.match(path.basename(input), /^input\.mp4$/);
      assert.ok(path.basename(path.dirname(input)).startsWith('video-check-'));
      assert.ok(!fs.existsSync(input), 'temp file removed');
    } finally { sandbox.runFfprobe = realRun; delete require.cache[vPath]; }
  });
});

describe('uploads end to end (real ffmpeg-made files)', { skip: !hasFfmpeg && 'ffmpeg not installed' }, () => {
  let server; let base; let received; let dir; const files = {};
  const make = (name, input, out) => {
    const f = path.join(dir, name);
    execFileSync('ffmpeg', ['-v', 'error', '-y', ...input, ...out, f]);
    files[name] = fs.readFileSync(f);
  };
  before(async () => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'vid-fixtures-'));
    const src = (size, rate, sec = 1) => ['-f', 'lavfi', '-i', `testsrc=size=${size}:rate=${rate}:duration=${sec}`];
    make('ok.mp4', [...src('320x240', 25, 2), '-f', 'lavfi', '-i', 'sine=duration=2'], ['-c:v', 'libx264', '-c:a', 'aac', '-shortest']);
    make('ok.mov', src('320x240', 25), ['-c:v', 'libx264', '-f', 'mov']);
    make('ok.webm', src('320x240', 25), ['-c:v', 'libvpx', '-f', 'webm']);
    make('mpeg4.mov', src('320x240', 25), ['-c:v', 'mpeg4', '-f', 'mov']);
    make('ok.mkv', src('320x240', 25), ['-c:v', 'libx264', '-f', 'matroska']);
    make('fps120.mp4', src('320x240', 120), ['-c:v', 'libx264']);
    make('wide.mp4', src('5000x100', 25), ['-c:v', 'libx264']);
    make('audio.mp4', ['-f', 'lavfi', '-i', 'sine=duration=2'], ['-c:a', 'aac', '-f', 'mp4']);
    const app = express();
    app.post('/up', uploadSocialMedia('media'), (req, res) => { received = req.files; res.json({ ok: true }); });
    app.use((err, req, res, next) => res.status(err.statusCode || 500).json({ error: err.message })); // eslint-disable-line no-unused-vars
    await new Promise((r) => { server = app.listen(0, '127.0.0.1', r); });
    base = `http://127.0.0.1:${server.address().port}`;
  });
  after(async () => { await new Promise((r) => server.close(r)); fs.rmSync(dir, { recursive: true, force: true }); });

  const send = async (parts) => {
    received = null;
    const fd = new FormData();
    for (const [bytes, type, name] of parts) fd.append('media', new Blob([bytes], { type }), name);
    const res = await fetch(`${base}/up`, { method: 'POST', body: fd });
    return { status: res.status, body: await res.json() };
  };

  test('genuine MP4, MOV and WebM are accepted, and the verified type replaces the claimed one', async () => {
    let r = await send([[files['ok.mp4'], 'application/octet-stream', 'a.bin']]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(received[0].mimetype, 'video/mp4');
    assert.equal(received[0].verified.ext, 'mp4');
    assert.equal(received[0].verified.videoCodec, 'h264');
    r = await send([[files['ok.mov'], 'video/mp4', 'a.mp4']]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(received[0].mimetype, 'video/quicktime');
    r = await send([[files['ok.webm'], 'video/webm', 'a.webm']]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.equal(received[0].verified.videoCodec, 'vp8');
  });
  test('a hostile filename or a lying Content-Type does not decide the stored extension', async () => {
    await send([[files['ok.mp4'], 'text/html', '../../x.html']]);
    assert.equal(received[0].verified.ext, 'mp4');
  });
  test('HTML, a script, a playlist and random bytes labelled video/mp4 are refused', async () => {
    for (const bytes of [Buffer.from('<html><script>alert(1)</script></html>'), Buffer.from('#!/bin/sh\nrm -rf /\n'), Buffer.from('#EXTM3U\n#EXT-X-VERSION:3\nhttp://169.254.169.254/\n'), Buffer.from(Array.from({ length: 600 }, (_, i) => (i * 37) % 256))]) {
      assert.equal((await send([[bytes, 'video/mp4', 'a.mp4']])).status, 400);
    }
  });
  test('a Matroska file (not WebM) labelled WebM is refused', async () => assert.equal((await send([[files['ok.mkv'], 'video/webm', 'a.webm']])).status, 400));
  test('a video with an unsupported codec is refused with a useful message', async () => {
    const r = await send([[files['mpeg4.mov'], 'video/quicktime', 'a.mov']]);
    assert.equal(r.status, 400);
    assert.match(r.body.error, /mpeg4.*codec/);
  });
  test('over the frame-rate limit and over the resolution limit are refused', async () => {
    assert.match((await send([[files['fps120.mp4'], 'video/mp4', 'a.mp4']])).body.error, /frames per second/);
    assert.match((await send([[files['wide.mp4'], 'video/mp4', 'a.mp4']])).body.error, /larger than/);
  });
  test('an audio-only MP4 is refused as a video', async () => assert.equal((await send([[files['audio.mp4'], 'video/mp4', 'a.mp4']])).status, 400));
  test('a truncated video is refused', async () => {
    const cut = files['ok.mp4'].subarray(0, 600);
    assert.equal((await send([[cut, 'video/mp4', 'a.mp4']])).status, 400);
  });
  test('header-only fake: a valid ftyp followed by junk is refused by ffprobe', async () => {
    const fake = Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(8), Buffer.alloc(2000, 0x41)]);
    assert.equal((await send([[fake, 'video/mp4', 'a.mp4']])).status, 400);
  });
  test('images still work through the same endpoint, with their real type', async () => {
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#f00' } }).png().toBuffer();
    const jpeg = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#f00' } }).jpeg().toBuffer();
    assert.equal((await send([[png, 'image/jpeg', 'a.jpg'], [jpeg, 'image/png', 'b.png']])).status, 200);
    assert.deepEqual(received.map((f) => f.mimetype), ['image/png', 'image/jpeg']);
    assert.deepEqual(received.map((f) => f.verified.kind), ['image', 'image']);
  });
  test('SVG, GIF and PDF are still refused', async () => {
    const gif = await sharp({ create: { width: 5, height: 5, channels: 3, background: '#0f0' } }).gif().toBuffer();
    for (const [b, t] of [[Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>1</script></svg>'), 'image/png'], [gif, 'image/png'], [Buffer.from('%PDF-1.4\n%%EOF'), 'application/pdf']]) {
      assert.equal((await send([[b, t, 'x']])).status, 400);
    }
  });
  test('a video mixed with images is still caught later by the service (verified types are what it reads)', async () => {
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#f00' } }).png().toBuffer();
    // Both claim to be images, so the claimed-type check at the door lets them through: what the files REALLY are must then be what the service sees.
    // (Claiming one of each is refused at the door as a mix, which is the other half of the same rule.)
    const r = await send([[files['ok.mp4'], 'image/png', 'a.png'], [png, 'image/png', 'b.png']]);
    assert.equal(r.status, 200, JSON.stringify(r.body));
    assert.deepEqual(received.map((f) => f.mimetype), ['video/mp4', 'image/png'], 'claimed types must not survive');
    assert.deepEqual(received.map((f) => f.verified.kind), ['video', 'image']);
    assert.equal((await send([[files['ok.mp4'], 'image/png', 'a.png'], [png, 'video/mp4', 'b.mp4']])).status, 400, 'claiming one of each is refused at the door');
  });
  test('a file that is too large is refused before any probing', async () => {
    const big = Buffer.concat([files['ok.mp4'], Buffer.alloc(101 * 1024 * 1024)]);
    assert.equal((await send([[big, 'video/mp4', 'a.mp4']])).status, 413); // 413 "payload too large" is the honest status for this
  });
  test('an image over 5MB is refused', async () => {
    const png = await sharp({ create: { width: 20, height: 20, channels: 3, background: '#f00' } }).png().toBuffer();
    assert.equal((await send([[Buffer.concat([png, Buffer.alloc(5 * 1024 * 1024 + 1)]), 'image/png', 'a.png']])).status, 413);
  });
  test('no temp files are left behind', async () => {
    const before = fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('video-check-')).length;
    await send([[files['ok.mp4'], 'video/mp4', 'a.mp4']]);
    await send([[Buffer.concat([Buffer.from([0, 0, 0, 24]), Buffer.from('ftypisom'), Buffer.alloc(2000)]), 'video/mp4', 'a.mp4']]);
    assert.equal(fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('video-check-')).length, before);
  });
});
