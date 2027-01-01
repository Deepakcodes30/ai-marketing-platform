const fs = require('fs');
const path = require('path');
const os = require('os');
require('../utils/fonts.util').ensureBundledFonts(); // frame text is drawn with the bundled fonts
const sharp = require('sharp');
const { Op } = require('sequelize');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { Video, Script, Product, BrandProfile, ContentOpportunity } = require('../models');
const { reviewVideo } = require('./qualityJudge/videoReview');
const { buildPack } = require('./contextPack.service');
const contentDnaGuidance = require('./contentDna/guidance');
const { assertMembership } = require('./organizationAccess.service');
const { generateScript } = require('./scriptGeneration.service');
const { createScript } = require('./script.service');
const ttsProvider = require('./tts');
const storage = require('./storage');
const { generateReelClip, fetchReelResult } = require('./videoClip');
const credits = require('./credit.service');
const env = require('../config/env');
const { CreditHold } = require('../models');
const { getRequest, runAs } = require('../utils/requestContext.util');
const { guardProviderCall } = require('../utils/aiLog.util');
const AppError = require('../errors/AppError');
const { runFfmpeg: sandboxedFfmpeg, runFfprobe } = require('./mediaSandbox.service');

const EDITOR_ROLES = ['owner', 'admin', 'editor'];
const SIZE = 1080;
const FPS = 25;
const TRANSITION_DURATION = 0.5;
const MIN_SHOT_DURATION = 3;
const WORDS_PER_SECOND = 2.3; // natural narration pace, for estimating duration without real audio

// Every ffmpeg/ffprobe call goes through the sandboxed runner (scrubbed
// environment, timeout, concurrency cap, file-only protocols, kernel
// resource limits and network isolation where the host supports them) -
// see mediaSandbox.service. Names and signatures are unchanged so the
// call sites below didn't need to.
const runFfmpeg = (args) => sandboxedFfmpeg(args);

const getDuration = async (filePath) => {
  const { stdout } = await runFfprobe([
    '-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath,
  ]);
  return parseFloat(stdout.trim());
};

const hasAudioStream = async (filePath) => {
  const { stdout } = await runFfprobe(['-v', 'error', '-select_streams', 'a', '-show_entries', 'stream=index', '-of', 'csv=p=0', filePath]);
  return stdout.trim().length > 0;
};

const escapeXml = (str = '') =>
  str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

const wrapText = (text, maxCharsPerLine) => {
  const words = (text || '').split(' ').filter(Boolean);
  const lines = [];
  let current = '';
  for (const word of words) {
    const test = current ? `${current} ${word}` : word;
    if (test.length > maxCharsPerLine && current) {
      lines.push(current);
      current = word;
    } else {
      current = test;
    }
  }
  if (current) lines.push(current);
  return lines;
};

// One shot's still image - a clean typographic card naming what the scene
// shows, since there's no real footage or verified AI image generation to
// draw from. Honest placeholder, not a claim to depict the real scene.
const renderShotImage = async (visualText, backgroundColor) => {
  const fontSize = Math.round(SIZE * 0.06);
  const lines = wrapText(visualText, 24);
  const tspans = lines
    .map((line, i) => `<tspan x="50%" dy="${i === 0 ? 0 : fontSize * 1.3}">${escapeXml(line)}</tspan>`)
    .join('');
  const y = SIZE * 0.5 - (lines.length - 1) * fontSize * 0.65;

  const svg = `<svg width="${SIZE}" height="${SIZE}" xmlns="http://www.w3.org/2000/svg">
    <text x="50%" y="${y}" font-family="Inter, Arial, Helvetica, sans-serif" font-size="${fontSize}" font-weight="bold" fill="#FFFFFF" text-anchor="middle">${tspans}</text>
  </svg>`;

  const base = await sharp({ create: { width: SIZE, height: SIZE, channels: 3, background: backgroundColor } })
    .png()
    .toBuffer();
  return sharp(base).composite([{ input: Buffer.from(svg), top: 0, left: 0 }]).png().toBuffer();
};

// Builds the sequence of "shots" (still image + spoken line) a script maps
// to for a slideshow-style video: opening hook, each scene, closing CTA.
const buildShotsFromScript = (script) => {
  const shots = [];
  // the first frame is the hook itself and the last is the call to action, not a label naming them
  if (script.hook) shots.push({ visual: script.hook, voiceover: script.hook });
  for (const scene of script.scenes || []) {
    shots.push({ visual: scene.visual || scene.voiceover || '', voiceover: scene.voiceover || scene.visual || '' });
  }
  if (script.cta) shots.push({ visual: script.cta, voiceover: script.cta });
  return shots;
};

const buildOneShotClip = async ({ shot, workDir, index, includeVoiceover, includeCaptions, backgroundColor }) => {
  const imagePath = path.join(workDir, `shot-${index}.png`);
  const imageBuffer = await renderShotImage(shot.visual, backgroundColor);
  fs.writeFileSync(imagePath, imageBuffer);

  let audioPath = null;
  let duration;
  if (includeVoiceover && shot.voiceover) {
    const audioBuffer = await ttsProvider.synthesizeSpeech(shot.voiceover);
    audioPath = path.join(workDir, `shot-${index}.mp3`);
    fs.writeFileSync(audioPath, audioBuffer);
    duration = await getDuration(audioPath);
  } else {
    const wordCount = (shot.voiceover || '').split(' ').filter(Boolean).length;
    duration = Math.max(MIN_SHOT_DURATION, wordCount / WORDS_PER_SECOND);
  }

  const frames = Math.round(duration * FPS);
  const silentClipPath = path.join(workDir, `shot-${index}-silent.mp4`);
  await runFfmpeg([
    '-loop', '1', '-i', imagePath,
    '-vf', `scale=${SIZE * 2}:${SIZE * 2},zoompan=z='min(zoom+0.0015,1.2)':d=${frames}:s=${SIZE}x${SIZE}:fps=${FPS},format=yuv420p`,
    '-t', String(duration),
    silentClipPath,
  ]);

  let clipPath = silentClipPath;
  if (audioPath) {
    const withAudioPath = path.join(workDir, `shot-${index}-audio.mp4`);
    await runFfmpeg(['-i', silentClipPath, '-i', audioPath, '-c:v', 'copy', '-c:a', 'aac', '-shortest', withAudioPath]);
    clipPath = withAudioPath;
  }

  if (includeCaptions && shot.voiceover && String(shot.visual).trim() !== String(shot.voiceover).trim()) {
    const captionTextPath = path.join(workDir, `shot-${index}-caption.txt`);
    fs.writeFileSync(captionTextPath, wrapText(shot.voiceover, 40).join('\n'));
    const withCaptionPath = path.join(workDir, `shot-${index}-final.mp4`);
    await runFfmpeg([
      '-i', clipPath,
      '-vf',
      `drawtext=textfile=${captionTextPath}:fontsize=40:fontcolor=white:box=1:boxcolor=black@0.6:boxborderw=15:x=(w-text_w)/2:y=h-150:line_spacing=8`,
      '-c:a', 'copy',
      withCaptionPath,
    ]);
    clipPath = withCaptionPath;
  }

  return { clipPath, duration, hasAudio: !!audioPath };
};

// Chains xfade across N clips - each transition's offset is the cumulative
// duration so far minus the number of transitions already consumed times
// the transition length (verified against real ffmpeg output beforehand).
const concatenateWithCrossfade = async ({ clips, workDir }) => {
  const inputArgs = clips.flatMap((c) => ['-i', c.clipPath]);
  const hasAnyAudio = clips.some((c) => c.hasAudio);

  let videoFilter = '';
  let cumulative = 0;
  let lastLabel = '0:v';
  for (let i = 1; i < clips.length; i++) {
    cumulative += clips[i - 1].duration;
    const offset = cumulative - i * TRANSITION_DURATION;
    const outLabel = i === clips.length - 1 ? 'vout' : `v${i}`;
    videoFilter += `[${lastLabel}][${i}:v]xfade=transition=fade:duration=${TRANSITION_DURATION}:offset=${offset}[${outLabel}];`;
    lastLabel = outLabel;
  }

  let audioFilter = '';
  let mapArgs = ['-map', '[vout]'];
  if (hasAnyAudio) {
    const audioLabels = clips.map((_, i) => `[${i}:a]`).join('');
    audioFilter = `${audioLabels}concat=n=${clips.length}:v=0:a=1[aout]`;
    mapArgs = ['-map', '[vout]', '-map', '[aout]'];
  }

  const filterComplex = videoFilter + audioFilter;
  const outputPath = path.join(workDir, 'concatenated.mp4');

  await runFfmpeg([...inputArgs, '-filter_complex', filterComplex, ...mapArgs, outputPath]);
  return outputPath;
};

// musicFormat is the demuxer sniffed from the file's real bytes at upload
// time; forcing it with -f means ffmpeg never guesses a format from the
// extension or content. A slideshow rendered without voiceover has no audio
// stream of its own, so the music becomes the audio track outright; with a
// voiceover, the music is mixed underneath it.
const mixInMusic = async ({ videoPath, musicPath, musicFormat, workDir }) => {
  const outputPath = path.join(workDir, 'with-music.mp4');
  const videoHasAudio = await hasAudioStream(videoPath);
  const filter = videoHasAudio
    ? '[1:a]volume=0.15,aloop=loop=-1:size=2e9[music];[0:a][music]amix=inputs=2:duration=first[aout]'
    : '[1:a]volume=0.15,aloop=loop=-1:size=2e9[aout]';
  await runFfmpeg([
    '-i', videoPath,
    '-f', musicFormat, '-i', musicPath,
    '-filter_complex', filter,
    '-map', '0:v', '-map', '[aout]',
    '-c:v', 'copy', '-c:a', 'aac', '-shortest',
    outputPath,
  ]);
  return outputPath;
};

// Overlays a real narration track onto a silent (or ambient-audio) AI-
// generated clip - the video's own audio is kept at low volume rather
// than replaced outright, since Seedance-generated clips can include
// genuine ambient sound worth preserving under the voice.
const overlayVoiceover = async ({ videoPath, audioPath, workDir }) => {
  const outputPath = path.join(workDir, 'with-voiceover.mp4');
  // The generated clip's own ambient audio may not exist - generate_audio
  // is requested from the third-party model, not guaranteed, and can fail
  // silently or be unsupported by a future model version. When there's
  // nothing to duck under the narration, the voiceover becomes the sole
  // audio track outright, matching mixInMusic's same real fix.
  const clipHasAudio = await hasAudioStream(videoPath);
  const filter = clipHasAudio
    ? '[0:a]volume=0.2[bg];[1:a]volume=1.0[voice];[bg][voice]amix=inputs=2:duration=first[aout]'
    : '[1:a]volume=1.0[aout]';
  await runFfmpeg([
    '-i', videoPath,
    '-i', audioPath,
    '-filter_complex', filter,
    '-map', '0:v', '-map', '[aout]',
    '-c:v', 'copy', '-c:a', 'aac', '-shortest',
    outputPath,
  ]);
  return outputPath;
};

// Honest estimate, not a reconciled real bill - fal.ai's Seedance Fast
// tier defaults to short clips (typically ~5s) at roughly $0.02-$0.09/sec
// as of this build (see env.js's fal config for the source). Using the
// midpoint of that range against a 5-second clip gives ~$0.25/video -
// close enough to make real spend visible without needing to parse
// fal.ai's own billing API, which this doesn't attempt.
const ESTIMATED_COST_PER_VIDEO_USD = 0.25;

const VALID_VIDEO_STYLES = ['ugc', 'cinematic', 'voiceover'];

// Real AI-generated Reels, genuinely different from generateVideo above -
// that function assembles a slideshow of static images with ffmpeg;
// this one generates actual AI motion video (via fal.ai's Seedance
// model) grounded in a real product photo, matching whichever style
// (ugc/cinematic/voiceover) the caller's content plan decided fits.
// `dna`: a Content DNA guidance object the caller already has (undefined = load it here). Only its visual side reaches the video prompt.
// `hold`: a credit hold the CALLER took for this one reel (a batch takes one per reel, because one request can make several); the reel ties itself to it, and the caller settles it from the
// returned video's status (completed: keep, failed: give back, pending: leave it - recoverVideos settles it). Without it, the hold of the request this runs in is used (see below).
const generateReel = async (organizationId, userId, { topic, contentConcept, videoStyle, productName, dna: givenDna, hold = null }) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  const style = VALID_VIDEO_STYLES.includes(videoStyle) ? videoStyle : 'cinematic';
  if (!productName) {
    throw new AppError('Generating a real AI reel needs a real product with photos - select one, or use the slideshow-style video generator instead.', 400, 'VALIDATION_ERROR');
  }
  const product = await Product.findOne({ where: { organizationId, name: productName } });
  if (!product) throw new AppError('Selected product not found.', 404, 'NOT_FOUND');
  if (!product.images?.length) {
    throw new AppError(`"${product.name}" has no photos yet - add product photos first.`, 400, 'VALIDATION_ERROR');
  }
  // Same brand-consistency grounding Creative Studio already applies to
  // static images - a real gap this newer feature had missed, since
  // nothing here previously referenced brand colors or visual style at
  // all, only the topic and product photo.
  const brandProfile = await BrandProfile.findOne({ where: { organizationId } });
  const brandGrounding = [
    brandProfile?.brandColors?.length ? `Use a color palette consistent with these brand colors: ${brandProfile.brandColors.join(', ')}.` : null,
    brandProfile?.visualStyle ? `Overall visual style: ${brandProfile.visualStyle}.` : null,
  ]
    .filter(Boolean)
    .join(' ');
  // what this brand's own best-performing pictures and videos tend to look like (an association measured on its real posts; empty until something is learned)
  const learnedVisuals = contentDnaGuidance.visualSentence(givenDna === undefined ? await contentDnaGuidance.forOrg(organizationId).catch(() => null) : givenDna);

  const video = await Video.create({
    organizationId,
    topic: topic || null,
    generationMethod: 'ai_reel',
    videoStyle: style,
    productId: product.id,
    hasVoiceover: style === 'voiceover',
    status: 'pending',
  });

  // Long-running work: the provider job can outlive this request. Its id is saved as soon as the provider accepts it (so a restart can find it), and the credit hold
  // is tied to it (so the cleanup job leaves it alone). Until the outcome is known the hold is neither kept nor given back; see creditGate and recoverVideos.
  const req = getRequest();
  const REQUEST_HOLD_ACTIONS = ['content_item_video', 'content_item_switch']; // the routes whose single request makes exactly one reel
  const requestHold = req && req.creditHold && REQUEST_HOLD_ACTIONS.includes(req.creditHold.actionKey) ? req.creditHold : null;
  const holdInfo = hold || requestHold;
  const op = requestHold && !hold ? { active: false } : null;
  if (op) req.creditOp = op;
  let enqueuedId = null;
  const onEnqueue = async (id) => {
    enqueuedId = id;
    await Video.update({ providerRequestId: String(id).slice(0, 120), creditHoldId: holdInfo ? holdInfo.id : null }, { where: { id: video.id } });
    if (holdInfo) { await credits.attachOperation(holdInfo.id, `video:${video.id}`); op.active = true; }
  };

  try {
    const clipBuffer = await generateReelClip({
      prompt: `${topic}. ${contentConcept || ''} ${brandGrounding} ${learnedVisuals}`.replace(/\s+/g, ' ').trim(),
      style,
      imageUrl: product.images[0],
    }, { onEnqueue });
    const done = await finishReel(video, clipBuffer, { narration: `${topic}. ${contentConcept || ''}`.trim() });
    if (op) op.active = false; // delivered (or already settled by someone else): the gate settles normally
    return done;
  } catch (err) {
    console.error('[videoGeneration] real AI reel generation failed:', err.message);
    // Once the provider has accepted the job, only a definite refusal from it proves nothing was produced. A timeout, a network error or a failure while saving
    // leaves the outcome open: the video stays pending and recoverVideos settles it (and the credits) later.
    const definite = !enqueuedId || (err && err.status >= 400 && err.status < 500) || (err && err.definite) === true || /returned no video URL|not configured/.test(err && err.message || '');
    if (!definite) {
      const marker = err && (err.uncertain || err.errorType === 'UncertainOutcomeError') ? 'provider outcome unknown (timed out waiting)' : `post-processing failed: ${String(err && err.message || 'error').slice(0, 200)}`;
      try { await Video.update({ errorMessage: marker }, { where: { id: video.id, status: 'pending' } }); } catch (e) { /* recovery works from the provider job id */ }
      await video.reload().catch(() => {});
      return video;
    }
    await Video.update({ status: 'failed', errorMessage: err.message || 'Unknown error' }, { where: { id: video.id, status: 'pending' } });
    if (op) op.active = false; // a definite failure: the gate gives the credits back
    await video.reload().catch(() => {});
    return video;
  }
};

// Turns a finished provider clip into the delivered reel (voiceover, storage) and marks the video completed - once. If the video was already settled by another
// process (the request and the recovery job can race), nothing is overwritten and the current row is returned.
const finishReel = async (video, clipBuffer, { narration } = {}) => {
  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `reel-${video.id}-`));
  try {
    let finalPath = path.join(workDir, 'clip.mp4');
    fs.writeFileSync(finalPath, clipBuffer);
    if (video.videoStyle === 'voiceover') {
      const audioBuffer = await ttsProvider.synthesizeSpeech(narration || video.topic || '');
      const audioPath = path.join(workDir, 'voiceover.mp3');
      fs.writeFileSync(audioPath, audioBuffer);
      finalPath = await overlayVoiceover({ videoPath: finalPath, audioPath, workDir });
    }
    const { url: videoUrl } = await storage.saveFile(fs.readFileSync(finalPath), { folder: 'videos', filename: `reel-${video.id}-${randomFilenameToken()}.mp4` });
    const [n] = await Video.update({ status: 'completed', videoUrl, errorMessage: null, estimatedCostUsd: ESTIMATED_COST_PER_VIDEO_USD }, { where: { id: video.id, status: 'pending' } });
    await video.reload();
    return video; // n === 0: already settled by another process; the row is returned as it now is
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
};

// Settles AI reels whose request ended (or never finished) before the provider answered. Safe to run on several servers at once: each video is claimed atomically, and
// its final state is written only while it is still pending. Returns counts so a run is visible.
//   completed     the provider finished: the reel is delivered and the credits are kept (if the hold is still held; if it was already given back the reel is NOT delivered)
//   failed        the provider said it failed, or it never accepted the job: nothing delivered, credits given back
//   running       still rendering: left alone until the hard maximum (BILLING_OPERATION_MAX_MINUTES), then abandoned: credits given back and an alert line is logged
//   reconciled    a hold whose video was settled but whose credits were not (a crash between the two) is settled now
const recoverVideos = async ({ now = new Date(), minAgeMs = env.fal.waitTimeoutMs + 5 * 60000, claimMs = 10 * 60000, limit = 50, organizationId = null } = {}) => {
  const stats = { checked: 0, completed: 0, failed: 0, running: 0, unknown: 0, skipped: 0, reconciled: 0 };
  const hardCut = new Date(now.getTime() - env.billing.operationMaxMinutes * 60000);
  const rows = await Video.findAll({ where: { status: 'pending', generationMethod: 'ai_reel', createdAt: { [Op.lt]: new Date(now.getTime() - minAgeMs) }, ...(organizationId ? { organizationId } : {}) }, order: [['id', 'ASC']], limit });
  for (const row of rows) {
    const [claimed] = await Video.update({ recoveryClaimedAt: now }, { where: { id: row.id, status: 'pending', [Op.or]: [{ recoveryClaimedAt: null }, { recoveryClaimedAt: { [Op.lt]: new Date(now.getTime() - claimMs) } }] } });
    if (!claimed) { stats.skipped += 1; continue; }
    stats.checked += 1;
    const settleCredits = async (keep) => { if (row.creditHoldId) await (keep ? credits.commit(row.creditHoldId) : credits.release(row.creditHoldId, 'video not delivered')); };
    const fail = async (why) => { const [n] = await Video.update({ status: 'failed', errorMessage: why }, { where: { id: row.id, status: 'pending' } }); if (n) { await settleCredits(false); stats.failed += 1; } };
    try {
      if (!row.providerRequestId) { await fail('The provider never accepted this video.'); continue; }
      const r = await fetchReelResult(row.providerRequestId);
      if (r.state === 'failed') { await fail('The provider reported that the video failed.'); continue; }
      if (r.state === 'completed') {
        const hold = row.creditHoldId ? await CreditHold.findByPk(row.creditHoldId, { attributes: ['id', 'status'] }) : null;
        if (hold && hold.status !== 'held' && hold.status !== 'committed') { await fail('Credits for this video had already been returned, so it was not delivered.'); continue; }
        if (!/^post-processing/.test(row.errorMessage || '')) {
          // the original attempt did not record the provider's usage (it timed out or the process died), so the finished job is recorded now - once
          await runAs({ organizationId: row.organizationId, job: 'video.recover' }, () => guardProviderCall({ kind: 'video', provider: 'fal', model: env.fal.videoModel, operation: 'recover', settling: true }, async (report) => { report({ videos: 1 }); }));
        }
        const done = await finishReel(row, r.buffer, { narration: row.topic });
        if (done.status === 'completed') { await settleCredits(true); stats.completed += 1; }
        continue;
      }
      if (row.createdAt < hardCut) {
        console.error(JSON.stringify({ event: 'video_abandoned_unknown_outcome', videoId: row.id, organizationId: row.organizationId, note: 'the provider job may still run and be billed; credits returned' }));
        await fail('Abandoned: the provider did not finish within the maximum wait.');
        continue;
      }
      stats[r.state === 'running' ? 'running' : 'unknown'] += 1;
    } catch (err) {
      stats.unknown += 1;
      console.error(JSON.stringify({ event: 'video_recovery_error', videoId: row.id, errorType: err && err.name }));
    }
  }
  // credits left unsettled by a crash between "video settled" and "hold settled"
  const holds = await CreditHold.findAll({ where: { status: 'held', operationRef: { [Op.like]: 'video:%' }, createdAt: { [Op.lt]: new Date(now.getTime() - 2 * 60000) }, ...(organizationId ? { organizationId } : {}) }, limit });
  for (const h of holds) {
    const v = await Video.findByPk(Number(String(h.operationRef).slice(6)), { attributes: ['id', 'status'] });
    if (!v || v.status === 'pending') continue;
    if (await (v.status === 'completed' ? credits.commit(h.id) : credits.release(h.id, 'video not delivered'))) stats.reconciled += 1;
  }
  return stats;
};

// Reviews a rendered video. A failure to review is recorded as "no review" and never fails the video.
const reviewFinishedVideo = async ({ organizationId, script, shots, useVoiceover, useCaptions, hasMusic, finalPath, clips }) => {
  const out = { quality: null, status: null, opportunityId: script.opportunityId || null, productId: null };
  try {
    const [durationSec, hasAudio] = await Promise.all([getDuration(finalPath).catch(() => null), hasAudioStream(finalPath).catch(() => null)]);
    let opportunity = null;
    if (script.opportunityId) opportunity = await ContentOpportunity.findOne({ where: { id: script.opportunityId, organizationId } });
    if (!opportunity) out.opportunityId = null;
    let facts = null; let productName = null;
    try {
      const pack = await buildPack({ organizationId, task: 'video', request: { topic: script.topic, productName: opportunity && opportunity.productName, pillarName: script.pillarName } });
      facts = pack.facts; productName = pack.facts.product ? pack.facts.product.name : null; out.productId = pack.facts.product ? pack.facts.product.id : null;
    } catch (err) { /* no facts: the claim guard is skipped, the structural review still runs */ }
    const review = reviewVideo(script, shots, {
      productName, captions: useCaptions, voiceover: useVoiceover, music: hasMusic, facts,
      measured: { durationSec: Number.isFinite(durationSec) ? Math.round(durationSec * 10) / 10 : null, hasAudio, shotSeconds: clips.map((c) => Math.round(c.duration * 10) / 10) },
    });
    out.quality = review; out.status = review.status;
    if (opportunity && ['suggested', 'approved'].includes(opportunity.status)) await opportunity.update({ status: 'used' });
  } catch (err) {
    console.error(JSON.stringify({ event: 'video_review_failed', errorType: err && err.name }));
  }
  return out;
};

const generateVideo = async (organizationId, userId, data, musicFile) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);

  // A music file that didn't come through audioUpload.middleware has no
  // server-verified format, and its client-supplied name/type can't be
  // trusted - refuse up front, before a record is created or anything is spent.
  if (musicFile && !musicFile.audio) {
    throw new AppError('Background music must be uploaded as an audio file.', 400, 'VALIDATION_ERROR');
  }

  const { scriptId, topic, scriptType, includeVoiceover, includeCaptions } = data;

  let script;
  if (scriptId) {
    script = await Script.findOne({ where: { id: scriptId, organizationId } });
    if (!script) throw new AppError('Script not found.', 404, 'NOT_FOUND');
  } else if (topic && scriptType) {
    const generated = await generateScript(organizationId, userId, { scriptType, topic });
    // generateScript only returns raw AI output, it doesn't persist - save
    // it as a real Script so it's reusable in the Scripts library too, and
    // this video has a genuine scriptId to link back to.
    script = await createScript(organizationId, userId, {
      scriptType,
      topic,
      hook: generated.hook,
      scenes: generated.scenes,
      cta: generated.cta,
      estimatedLength: generated.estimatedLength,
      hookId: generated.hookId,
      source: 'ai_generated',
    });
  } else {
    throw new AppError('Provide either an existing scriptId, or a topic and scriptType to generate one.', 400, 'VALIDATION_ERROR');
  }

  const shots = buildShotsFromScript(script);
  if (shots.length === 0) {
    throw new AppError('This script has no content to build a video from.', 400, 'VALIDATION_ERROR');
  }

  const video = await Video.create({
    organizationId,
    scriptId: script.id || null,
    topic: topic || script.topic || null,
    scenes: shots,
    hasVoiceover: includeVoiceover === 'true' || includeVoiceover === true,
    status: 'pending',
  });

  const workDir = fs.mkdtempSync(path.join(os.tmpdir(), `video-${video.id}-`));

  try {
    const useVoiceover = includeVoiceover === 'true' || includeVoiceover === true;
    const useCaptions = includeCaptions !== 'false' && includeCaptions !== false;
    const backgroundColors = ['#5B4FE5', '#4A3FD1', '#6C5FF0'];

    const clips = [];
    for (const [i, shot] of shots.entries()) {
      const clip = await buildOneShotClip({
        shot,
        workDir,
        index: i,
        includeVoiceover: useVoiceover,
        includeCaptions: useCaptions,
        backgroundColor: backgroundColors[i % backgroundColors.length],
      });
      clips.push(clip);
    }

    let finalPath =
      clips.length > 1 ? await concatenateWithCrossfade({ clips, workDir }) : clips[0].clipPath;

    let musicUrl = null;
    if (musicFile) {
      // Extension and demuxer were decided server-side from the file's real
      // bytes (see audioUpload.middleware); the client's filename is never
      // used - the stored copy lands in a publicly served folder, where a
      // client-chosen extension like .html would be a stored-XSS vector.
      const { ext: musicExt, ffmpegFormat: musicFormat } = musicFile.audio;
      const musicPath = path.join(workDir, `music-input${musicExt}`);
      fs.writeFileSync(musicPath, musicFile.buffer);
      finalPath = await mixInMusic({ videoPath: finalPath, musicPath, musicFormat, workDir });
      const { url } = await storage.saveFile(musicFile.buffer, {
        folder: 'video-music',
        filename: `music-${video.id}-${randomFilenameToken()}${musicExt}`,
      });
      musicUrl = url;
    }

    const finalBuffer = fs.readFileSync(finalPath);
    const { url: videoUrl } = await storage.saveFile(finalBuffer, {
      folder: 'videos',
      filename: `video-${video.id}-${randomFilenameToken()}.mp4`,
    });

    // the video-specific review: structure from the script, plus what was measured in the finished file. It never stops the video being kept; it says what to check.
    const review = await reviewFinishedVideo({ organizationId, script, shots, useVoiceover, useCaptions, hasMusic: !!musicFile, finalPath, clips });
    await video.update({ status: 'completed', videoUrl, musicUrl, quality: review.quality, qualityStatus: review.status, opportunityId: review.opportunityId, productId: review.productId || video.productId });
    return video;
  } catch (err) {
    console.error('[videoGeneration] failed:', err);
    await video.update({ status: 'failed', errorMessage: err.message || 'Unknown error' });
    return video;
  } finally {
    fs.rmSync(workDir, { recursive: true, force: true });
  }
};

const listVideos = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  return Video.findAll({ where: { organizationId }, order: [['createdAt', 'DESC']] });
};

const deleteVideo = async (organizationId, userId, videoId) => {
  await assertMembership(organizationId, userId, EDITOR_ROLES);
  const video = await Video.findOne({ where: { id: videoId, organizationId } });
  if (!video) throw new AppError('Video not found.', 404, 'NOT_FOUND');
  await video.destroy();
};

// Real, honest visibility into what AI reel generation has actually
// cost this month - the one feature in this platform with meaningfully
// non-trivial per-unit cost (everything else runs to fractions of a
// cent), so it's the one place a running total genuinely matters.
const getReelSpendSummary = async (organizationId, userId) => {
  await assertMembership(organizationId, userId);
  const startOfMonth = new Date();
  startOfMonth.setDate(1);
  startOfMonth.setHours(0, 0, 0, 0);

  const reelsThisMonth = await Video.findAll({
    where: { organizationId, generationMethod: 'ai_reel', status: 'completed', createdAt: { [Op.gte]: startOfMonth } },
    attributes: ['estimatedCostUsd'],
  });

  return {
    reelsGeneratedThisMonth: reelsThisMonth.length,
    estimatedSpendThisMonthUsd: reelsThisMonth.reduce((sum, v) => sum + Number(v.estimatedCostUsd || 0), 0),
    perVideoEstimateUsd: ESTIMATED_COST_PER_VIDEO_USD,
  };
};

module.exports = { buildShotsFromScript, generateVideo, generateReel, recoverVideos, getReelSpendSummary, listVideos, deleteVideo };
