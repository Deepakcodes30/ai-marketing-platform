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
const MAX_VIDEO_BYTES = env.media.maxVideoUploadMb * 1024 * 1024;

// No MIME-based fileFilter on purpose (same reasoning as the audio upload):
// the client-supplied Content-Type is untrusted metadata. Every file is
// proven by its ACTUAL bytes - an image by Sharp, a video by container
// sniffing plus ffprobe in the media sandbox - and what the file really is
// replaces what it claimed: req.file.mimetype is overwritten with the
// verified type, and req.file.verified carries the extension to store it
// under (never taken from the client's filename).
const socialMediaUpload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_VIDEO_BYTES },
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

const uploadSocialMedia = (fieldName = 'media') => (req, res, next) => {
  socialMediaUpload.array(fieldName, MAX_CAROUSEL_ITEMS)(req, res, async (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError(`One or more files are too large. Maximum size is ${env.media.maxVideoUploadMb}MB each.`, 400, 'VALIDATION_ERROR'));
      }
      if (err instanceof multer.MulterError && err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(new AppError(`Too many files. Instagram allows up to ${MAX_CAROUSEL_ITEMS} items in a carousel.`, 400, 'VALIDATION_ERROR'));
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

module.exports.uploadSocialMedia = uploadSocialMedia;
module.exports.MAX_CAROUSEL_ITEMS = MAX_CAROUSEL_ITEMS;
// Reads the VERIFIED type (set by uploadSocialMedia) and falls back to the mimetype only for files that did not come through it.
module.exports.isVideoMimeType = (mimetype) => String(mimetype || '').startsWith('video/');
module.exports.storedExtension = (file) => (file.verified && file.verified.ext) || (file.mimetype || '').split('/')[1] || 'bin';
