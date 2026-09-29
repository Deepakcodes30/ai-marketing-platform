const multer = require('multer');
const fs = require('fs');
const os = require('os');
const path = require('path');
const env = require('../config/env');
const AppError = require('../errors/AppError');
const { sniffAudio } = require('../utils/audioSniff.util');
const { runFfprobe } = require('../services/mediaSandbox.service');

const MAX_BYTES = env.media.maxAudioUploadMb * 1024 * 1024;
const MIN_SECONDS = 1;

// No MIME-based fileFilter here on purpose. Client-supplied MIME type is
// untrusted metadata, and an early rejection on it - even with a
// permissive allowlist - risks turning away a genuinely valid file sent
// with an unusual or proxy-rewritten Content-Type. The signature sniff
// below is the one, authoritative gate: every accepted file is proven to
// really be one of the supported audio formats by its actual bytes.
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_BYTES, files: 1 },
});

const invalid = (message) => new AppError(message, 400, 'VALIDATION_ERROR');

// Confirms the sniffed file really is playable audio, using the sandboxed
// ffprobe with the demuxer forced to what we sniffed (so ffprobe never
// guesses a format from the content). The file is written under a name
// WE choose, in a private temp dir that's always removed.
const verifyWithFfprobe = async (file, sniffed) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'audio-check-'));
  try {
    const inputPath = path.join(dir, `input${sniffed.ext}`);
    fs.writeFileSync(inputPath, file.buffer);

    let info;
    try {
      const { stdout } = await runFfprobe([
        '-v', 'error',
        '-f', sniffed.ffmpegFormat,
        '-show_entries', 'format=duration:stream=codec_type:stream_disposition=attached_pic',
        '-of', 'json',
        inputPath,
      ]);
      info = JSON.parse(stdout);
    } catch (err) {
      if (err instanceof AppError) throw err; // e.g. the processing queue is full (503)
      throw invalid('This audio file appears to be corrupted or is not a supported audio format.');
    }

    const streams = info.streams || [];
    if (!streams.some((s) => s.codec_type === 'audio')) {
      throw invalid('This file has no audio track.');
    }
    // Embedded cover art is normal in tagged MP3/M4A files; a real video
    // stream means someone uploaded a video as "music".
    if (streams.some((s) => s.codec_type === 'video' && !(s.disposition && s.disposition.attached_pic === 1))) {
      throw invalid('Background music must be an audio-only file, not a video.');
    }

    // ffprobe is lenient about MP3 and will report "N/A" for garbage that
    // merely resembles it, so a finite, sane duration is required.
    const duration = Number(info.format && info.format.duration);
    if (!Number.isFinite(duration) || duration < MIN_SECONDS) {
      throw invalid('This audio file is too short or its length could not be determined.');
    }
    if (duration > env.media.maxAudioSeconds) {
      throw invalid(`Background music can be at most ${Math.round(env.media.maxAudioSeconds / 60)} minutes long.`);
    }
    return duration;
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
};

// Drop-in for uploadMultiple('music', 1): populates req.files (an array
// with zero or one file) like before, but each accepted file also carries
// `audio` = { ext, ffmpegFormat, durationSeconds }, decided server-side.
const uploadAudio = (fieldName) => (req, res, next) => {
  upload.array(fieldName, 1)(req, res, async (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(invalid(`Audio file is too large. Maximum size is ${env.media.maxAudioUploadMb}MB.`));
      }
      if (err instanceof multer.MulterError && (err.code === 'LIMIT_UNEXPECTED_FILE' || err.code === 'LIMIT_FILE_COUNT')) {
        return next(invalid('Please upload a single music file.'));
      }
      return next(invalid(err.message));
    }

    try {
      for (const file of req.files || []) {
        const sniffed = sniffAudio(file.buffer);
        if (!sniffed) {
          throw invalid('This does not look like a supported audio file. Please upload an MP3, WAV, M4A, AAC, OGG or FLAC.');
        }
        const durationSeconds = await verifyWithFfprobe(file, sniffed);
        file.audio = { ext: sniffed.ext, ffmpegFormat: sniffed.ffmpegFormat, durationSeconds };
      }
    } catch (validationErr) {
      return next(validationErr);
    }
    return next();
  });
};

module.exports = { uploadAudio };
