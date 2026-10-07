const multer = require('multer');
const sharp = require('sharp');
const AppError = require('../errors/AppError');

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
// instance rather than parameterizing the one above, since the allowed
// mime types and size limit are both genuinely different, not just the count.
const SOCIAL_MEDIA_MIME_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'video/mp4', 'video/quicktime', 'video/webm'];
// Instagram's own documented carousel limit is 10 items - not an arbitrary
// choice here.
const MAX_CAROUSEL_ITEMS = 10;

const socialMediaUpload = multer({
  storage: multer.memoryStorage(),
  fileFilter: (req, file, cb) => {
    if (SOCIAL_MEDIA_MIME_TYPES.includes(file.mimetype)) {
      cb(null, true);
    } else {
      cb(new Error('Only images (PNG/JPEG/WEBP) or videos (MP4/MOV/WEBM) are allowed.'));
    }
  },
  limits: { fileSize: 100 * 1024 * 1024 }, // 100MB - real Reels need far more headroom than a 5MB image
});

const uploadSocialMedia = (fieldName = 'media') => (req, res, next) => {
  socialMediaUpload.array(fieldName, MAX_CAROUSEL_ITEMS)(req, res, async (err) => {
    if (err) {
      if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
        return next(new AppError('One or more files are too large. Maximum size is 100MB each.', 400, 'VALIDATION_ERROR'));
      }
      if (err instanceof multer.MulterError && err.code === 'LIMIT_UNEXPECTED_FILE') {
        return next(new AppError(`Too many files. Instagram allows up to ${MAX_CAROUSEL_ITEMS} items in a carousel.`, 400, 'VALIDATION_ERROR'));
      }
      return next(new AppError(err.message, 400, 'VALIDATION_ERROR'));
    }
    try {
      const imageFiles = (req.files || []).filter((f) => !f.mimetype.startsWith('video/'));
      await Promise.all(imageFiles.map(assertRealImage));
    } catch (validationErr) {
      return next(validationErr);
    }
    next();
  });
};

module.exports.uploadSocialMedia = uploadSocialMedia;
module.exports.MAX_CAROUSEL_ITEMS = MAX_CAROUSEL_ITEMS;
module.exports.isVideoMimeType = (mimetype) => mimetype.startsWith('video/');
