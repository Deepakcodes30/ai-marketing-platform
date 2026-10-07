// Verifies an uploaded video by what it ACTUALLY is, not what the client said. The caller has already sniffed the container from the bytes; this
// runs ffprobe (through the sandbox: scrubbed env, file-only protocols, timeout, CPU/memory caps, network namespace, bounded concurrency) with the
// demuxer forced to that container, then enforces codec, duration, resolution and frame-rate limits on what ffprobe really found.
const fs = require('fs');
const os = require('os');
const path = require('path');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const { runFfprobe } = require('./mediaSandbox.service');

// What each container may hold. Instagram and the other targets only take H.264/HEVC in MP4/MOV, and WebM carries VP8/VP9/AV1.
const VIDEO_CODECS = {
  mp4: ['h264', 'hevc'],
  mov: ['h264', 'hevc'],
  webm: ['vp8', 'vp9', 'av1'],
};
const AUDIO_CODECS = {
  mp4: ['aac', 'mp3', 'ac3', 'eac3', 'alac'],
  mov: ['aac', 'mp3', 'ac3', 'eac3', 'alac', 'pcm_s16le', 'pcm_s16be', 'pcm_s24le', 'pcm_s24be'],
  webm: ['opus', 'vorbis'],
};
// ffprobe's own name for each container family.
const FORMAT_NAMES = {
  mp4: ['mov', 'mp4', 'm4a', '3gp', '3g2', 'mj2'],
  mov: ['mov', 'mp4', 'm4a', '3gp', '3g2', 'mj2'],
  webm: ['matroska', 'webm'],
};
const MAX_STREAMS = 8; // phones add timecode/metadata tracks, but dozens of streams is a decoder-stress file
const MIN_SECONDS = 0.1;

const invalid = (message) => new AppError(message, 400, 'VALIDATION_ERROR');

// "30000/1001" -> 29.97. 0/0, "0/0", missing and garbage -> null.
const parseRate = (value) => {
  if (typeof value !== 'string') return null;
  const [n, d] = value.split('/').map(Number);
  if (!Number.isFinite(n) || !Number.isFinite(d) || d === 0 || n <= 0) return null;
  return n / d;
};

// Pure rule check over ffprobe's JSON, so every limit is testable without a video file.
const evaluateProbe = (info, sniffed, limits = env.media) => {
  const container = sniffed.container;
  const format = info.format || {};
  const streams = info.streams || [];

  const names = String(format.format_name || '').split(',');
  if (!names.some((n) => FORMAT_NAMES[container].includes(n))) {
    throw invalid('This file is not a genuine video of the type it claims to be.');
  }
  if (streams.length > MAX_STREAMS) throw invalid('This video has too many tracks.');

  const videos = streams.filter((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic === 1));
  if (videos.length === 0) throw invalid('This file has no video track.');
  if (videos.length > 1) throw invalid('This video has more than one video track. Please export it with a single video track.');
  const video = videos[0];

  if (!VIDEO_CODECS[container].includes(video.codec_name)) {
    throw invalid(`This video uses the "${video.codec_name || 'unknown'}" codec, which is not supported. Please export it as ${container === 'webm' ? 'VP8, VP9 or AV1' : 'H.264 or H.265 (HEVC)'}.`);
  }
  for (const audio of streams.filter((s) => s.codec_type === 'audio')) {
    if (!AUDIO_CODECS[container].includes(audio.codec_name)) {
      throw invalid(`This video has "${audio.codec_name || 'unknown'}" audio, which is not supported. Please export it with ${container === 'webm' ? 'Opus or Vorbis' : 'AAC'} audio.`);
    }
  }

  const duration = Number(format.duration);
  if (!Number.isFinite(duration) || duration < MIN_SECONDS) throw invalid('This video is too short or its length could not be determined.');
  if (duration > limits.maxVideoSeconds) {
    throw invalid(`Videos can be at most ${Math.round(limits.maxVideoSeconds / 60)} minutes long.`);
  }

  const width = Number(video.width); const height = Number(video.height);
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 16 || height < 16) throw invalid('This video has an invalid size.');
  if (width > limits.maxVideoWidth || height > limits.maxVideoHeight || width * height > limits.maxVideoPixels) {
    throw invalid(`This video is ${width}x${height}, which is larger than the supported maximum (about 4K).`);
  }

  // The average rate describes what plays; the container's base rate can be wildly high for variable-rate files, so it is only a fallback.
  const fps = parseRate(video.avg_frame_rate) || parseRate(video.r_frame_rate);
  if (!fps) throw invalid('This video\'s frame rate could not be determined.');
  if (fps > limits.maxVideoFps) throw invalid(`This video runs at ${Math.round(fps)} frames per second; the maximum is ${limits.maxVideoFps}.`);

  return {
    container, durationSeconds: duration, width, height, fps: Math.round(fps * 100) / 100,
    videoCodec: video.codec_name, audioCodec: (streams.find((s) => s.codec_type === 'audio') || {}).codec_name || null,
  };
};

// The file is written under a name WE choose, in a private temp dir (mkdtemp is 0700) that is always removed.
const probeVideo = async (buffer, sniffed) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'video-check-'));
  try {
    const inputPath = path.join(dir, `input.${sniffed.ext}`);
    fs.writeFileSync(inputPath, buffer, { mode: 0o600 });

    let info;
    try {
      const { stdout } = await runFfprobe([
        '-v', 'error',
        '-f', sniffed.ffmpegFormat, // never let ffprobe guess a demuxer
        '-probesize', String(20 * 1024 * 1024),
        '-analyzeduration', String(10 * 1000 * 1000),
        '-show_entries',
        'format=format_name,duration:stream=codec_type,codec_name,width,height,avg_frame_rate,r_frame_rate:stream_disposition=attached_pic',
        '-of', 'json',
        inputPath,
      ]);
      info = JSON.parse(stdout);
    } catch (err) {
      if (err instanceof AppError) throw err; // e.g. the processing queue is full (503)
      throw invalid('This video appears to be corrupted or is not a supported video format.');
    }
    return evaluateProbe(info, sniffed);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

module.exports = { probeVideo, evaluateProbe, parseRate, VIDEO_CODECS, AUDIO_CODECS };
