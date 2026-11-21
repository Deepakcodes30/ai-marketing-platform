const multer = require('multer');
const sharp = require('sharp');
const AppError = require('../errors/AppError');
const env = require('../config/env');
const { sniffVideo } = require('../utils/videoSniff.util');
const { probeVideo } = require('../services/videoValidation.service');

const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp'];

const fileFilter = (req, file, cb) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only PNG, JPEG, or WEBP images are allowed.'));
  }
};

// The mimetype multer reports is client-controlled metadata, not a
// genuine guarantee about the file's actual content - a malicious file
// with a forged Content-Type would otherwise pass the filter above
// untouched. This actually attempts to parse the real bytes as an
// image; a non-image (or corrupted) file genuinely fails here
// regardless of what it claimed to be.
const assertRealImage = async (file) => {
  try {
    const metadata = await sharp(file.buffer).metadata();
    if (!metadata.width || !metadata.height) throw new Error('not a real image');
    // sharp also reads SVG (which can carry script) and GIF/TIFF/etc. The real format, not the claimed one, must be on the allowlist.
    if (!['png', 'jpeg', 'webp'].includes(metadata.format)) throw new Error('format not allowed');
    return metadata;
  } catch {
    throw new AppError('This file is not a valid image - it may be corrupted or a different file type than it claims.', 400, 'VALIDATION_ERROR');
  }
};

// Files land in memory (req.file.buffer), not on disk directly — the actual
// persistence decision belongs to services/storage/, not this middleware.
const upload = multer({
  storage: multer.memoryStorage(),
  fileFilter,
  limits: { fileSize: 5 * 1024 * 1024 }, // 5MB
});

// multer reports rejections (bad file type, too large) via a plain Error
// or MulterError passed to next() — left as-is, those land in the generic
// error handler as an unhelpful 500. This wraps it into the same
// AppError/VALIDATION_ERROR shape every other endpoint uses.
const uploadSingle = (fieldName) => (req, res, next) => {
  upload.single(fieldName)(req, res, async (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError('File is too large. Maximum size is 5MB.', 400, 'VALIDATION_ERROR'));
      }
      return next(new AppError(err.message, 400, 'VALIDATION_ERROR'));
    }
    if (req.file) {
      try {
        await assertRealImage(req.file);
      } catch (validationErr) {
        return next(validationErr);
      }
    }
    next();
  });
};

// Same handling, multiple files under one field name (e.g. reference
// images for creative generation) — kept separate from uploadSingle rather
// than parameterizing it, since the multer .single()/.array() call shape
// genuinely differs, not just the count.
const uploadMultiple = (fieldName, maxCount = 5) => (req, res, next) => {
  upload.array(fieldName, maxCount)(req, res, async (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError('One or more files are too large. Maximum size is 5MB each.', 400, 'VALIDATION_ERROR'));
      }
      if (err instanceof multer.MulterError && err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(new AppError(`Too many files. Maximum is ${maxCount}.`, 400, 'VALIDATION_ERROR'));
      }
      return next(new AppError(err.message, 400, 'VALIDATION_ERROR'));
    }
    try {
      await Promise.all((req.files || []).map(assertRealImage));
    } catch (validationErr) {
      return next(validationErr);
    }
    next();
  });
};

module.exports = { uploadSingle, uploadMultiple };

// Separate from the image-only, 5MB config above - social posts need to
// accept real video files (Reels) which are far larger than a logo, plus
// multiple images in sequence for a carousel. Kept as its own multer
// instance rather than parameterizing the one above, since the size limit
// is genuinely different, not just the count.
// Instagram's own documented carousel limit is 10 items - not an arbitrary
// choice here.
const MAX_CAROUSEL_ITEMS = 10;
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_VIDEO_BYTES = env.media.maxVideoUploadMb * 1024 * 1024;
const FORM_ALLOWANCE_BYTES = 1024 * 1024; // caption, hashtags, dates and the multipart framing around the files
const MAX_CONCURRENT_UPLOADS_PER_USER = 2;

// A post is EITHER one video (up to the video limit) OR up to ten images (each
// up to the image limit) - never ten videos. So the most one request can
// legitimately carry is the larger of those two, not ten times the video
// limit. multer only limits each file on its own, so without this a single
// request could make the server hold ~1GB in memory before anything was checked.
const requestByteCap = ({ maxVideoBytes, maxImageBytes, maxItems, formAllowance = FORM_ALLOWANCE_BYTES }) => Math.max(maxVideoBytes, maxItems * maxImageBytes) + formAllowance;
const MAX_REQUEST_BYTES = requestByteCap({ maxVideoBytes: MAX_VIDEO_BYTES, maxImageBytes: MAX_IMAGE_BYTES, maxItems: MAX_CAROUSEL_ITEMS });

const tooLarge = (message) => new AppError(message, 413, 'PAYLOAD_TOO_LARGE');
const claimedImage = (file) => String(file.mimetype || '').startsWith('image/');
const claimedVideo = (file) => String(file.mimetype || '').startsWith('video/');

// multer's memory storage, plus the rules that must hold WHILE the bytes
// arrive (the client-claimed type is only a budget hint here; every file is
// still proven by its actual bytes afterwards): a running total across all
// files, the tighter image size, and one video per post with nothing else.
// Rejecting stops the file being collected, so nothing past the limit is kept.
const cappedMemoryStorage = ({ maxRequestBytes, maxImageBytes }) => ({
  _handleFile(req, file, cb) {
    const state = req.uploadState || (req.uploadState = { bytes: 0, files: 0, video: false });
    state.files += 1;
    if (claimedVideo(file)) {
      if (state.files > 1) return cb(new AppError('Only one video can be attached per post - multiple files are only supported for an image carousel.', 400, 'VALIDATION_ERROR'));
      state.video = true;
    } else if (state.video) {
      return cb(new AppError('A post can\'t mix images and video - choose one or the other.', 400, 'VALIDATION_ERROR'));
    }

    const chunks = [];
    let own = 0;
    let done = false;
    const fail = (err) => {
      if (done) return;
      done = true;
      chunks.length = 0;
      file.stream.removeAllListeners('data');
      file.stream.resume(); // discard the rest instead of holding it
      cb(err);
    };
    file.stream.on('data', (chunk) => {
      if (done) return;
      own += chunk.length;
      state.bytes += chunk.length;
      if (state.bytes > maxRequestBytes) return fail(tooLarge('This upload is too large.'));
      if (claimedImage(file) && own > maxImageBytes) return fail(tooLarge('Images can be at most ' + Math.round(maxImageBytes / 1024 / 1024) + 'MB. Videos are allowed up to ' + env.media.maxVideoUploadMb + 'MB.'));
      chunks.push(chunk);
    });
    file.stream.on('error', (err) => fail(err));
    file.stream.on('limit', () => fail(tooLarge('One or more files are too large. Maximum size is ' + env.media.maxVideoUploadMb + 'MB each.')));
    file.stream.on('end', () => {
      if (done) return;
      done = true;
      const buffer = Buffer.concat(chunks);
      cb(null, { buffer, size: buffer.length });
    });
  },
  _removeFile(req, file, cb) {
    delete file.buffer;
    cb(null);
  },
});

// No MIME-based fileFilter on purpose (same reasoning as the audio upload):
// the client-supplied Content-Type is untrusted metadata. Every file is
// proven by its ACTUAL bytes - an image by Sharp, a video by container
// sniffing plus ffprobe in the media sandbox - and what the file really is
// replaces what it claimed: req.file.mimetype is overwritten with the
// verified type, and req.file.verified carries the extension to store it
// under (never taken from the client's filename).
const createMulter = ({ maxVideoBytes, maxImageBytes, maxItems, formAllowance }) => multer({
  storage: cappedMemoryStorage({ maxRequestBytes: requestByteCap({ maxVideoBytes, maxImageBytes, maxItems, formAllowance }), maxImageBytes }),
  limits: {
    fileSize: maxVideoBytes,
    files: maxItems,
    fields: 40, // a post has a handful of text fields
    parts: maxItems + 40,
    fieldSize: 200 * 1024, // the longest real field is a caption
    headerPairs: 100,
  },
});

const NOT_SUPPORTED = 'Only images (PNG/JPEG/WEBP) or videos (MP4/MOV/WEBM) are allowed.';

const verifySocialFile = async (file) => {
  const sniffedVideo = sniffVideo(file.buffer);
  if (sniffedVideo) {
    const info = await probeVideo(file.buffer, sniffedVideo);
    file.mimetype = sniffedVideo.mime;
    file.verified = { kind: 'video', ext: sniffedVideo.ext, mime: sniffedVideo.mime, ...info };
    return;
  }
  // Not a video container: it must be a real image, and images keep their own tighter size cap.
  if (file.buffer.length > 5 * 1024 * 1024) {
    throw new AppError('Images can be at most 5MB. Videos are allowed up to ' + env.media.maxVideoUploadMb + 'MB.', 400, 'VALIDATION_ERROR');
  }
  let metadata;
  try {
    metadata = await assertRealImage(file);
  } catch {
    throw new AppError(NOT_SUPPORTED, 400, 'VALIDATION_ERROR');
  }
  file.mimetype = `image/${metadata.format}`;
  file.verified = { kind: 'image', ext: metadata.format, mime: file.mimetype, width: metadata.width, height: metadata.height };
};

// Builds the social-media upload middleware. The limits are parameters only so
// tests can use tiny ones; the app uses the defaults below.
const createSocialMediaUpload = ({ maxVideoBytes = MAX_VIDEO_BYTES, maxImageBytes = MAX_IMAGE_BYTES, maxItems = MAX_CAROUSEL_ITEMS, maxConcurrent = MAX_CONCURRENT_UPLOADS_PER_USER, formAllowance = FORM_ALLOWANCE_BYTES } = {}) => {
  const limits = { maxVideoBytes, maxImageBytes, maxItems, formAllowance };
  const maxRequestBytes = requestByteCap(limits);
  const parser = createMulter(limits);
  const inFlight = new Map(); // per user, in this process: bounds how much memory one person can hold at once

  return (fieldName = 'media') => (req, res, next) => {
    // An honest client declares its size up front: refuse before reading a byte.
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > maxRequestBytes) {
      return next(tooLarge('This upload is too large.'));
    }

    const who = String((req.user && req.user.id) || req.ip);
    const running = inFlight.get(who) || 0;
    if (running >= maxConcurrent) {
      return next(new AppError('You already have uploads in progress - wait for them to finish and try again.', 429, 'RATE_LIMITED'));
    }
    inFlight.set(who, running + 1);
    let released = false;
    const release = () => {
      if (released) return;
      released = true;
      const left = (inFlight.get(who) || 1) - 1;
      if (left <= 0) inFlight.delete(who); else inFlight.set(who, left);
    };
    res.on('close', release);
    req.on('aborted', release); // an interrupted upload must not hold its slot

    parser.array(fieldName, maxItems)(req, res, async (err) => {
      if (err) {
        if (err instanceof AppError) return next(err);
        if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
          return next(tooLarge(`One or more files are too large. Maximum size is ${env.media.maxVideoUploadMb}MB each.`));
        }
        if (err instanceof multer.MulterError && err.code === 'LIMIT_UNEXPECTED_FILE') {
          return next(new AppError(`Too many files. Instagram allows up to ${maxItems} items in a carousel.`, 400, 'VALIDATION_ERROR'));
        }
        if (err instanceof multer.MulterError) {
          return next(new AppError('This upload has too many or too large form fields.', 400, 'VALIDATION_ERROR'));
        }
        return next(new AppError(err.message, 400, 'VALIDATION_ERROR'));
      }
      try {
        // One at a time: each video check is a sandboxed subprocess, and a carousel of videos is not allowed anyway.
        for (const file of req.files || []) await verifySocialFile(file);
      } catch (validationErr) {
        return next(validationErr);
      }
      return next();
    });
  };
};

const uploadSocialMedia = createSocialMediaUpload();

module.exports.uploadSocialMedia = uploadSocialMedia;
module.exports.MAX_CAROUSEL_ITEMS = MAX_CAROUSEL_ITEMS;
module.exports.MAX_REQUEST_BYTES = MAX_REQUEST_BYTES;
module.exports.createSocialMediaUpload = createSocialMediaUpload;
// Reads the VERIFIED type (set by uploadSocialMedia) and falls back to the mimetype only for files that did not come through it.
module.exports.isVideoMimeType = (mimetype) => String(mimetype || '').startsWith('video/');
module.exports.storedExtension = (file) => (file.verified && file.verified.ext) || (file.mimetype || '').split('/')[1] || 'bin';
