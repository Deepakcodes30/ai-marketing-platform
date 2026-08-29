const multer = require('multer');
const AppError = require('../errors/AppError');

const ALLOWED_MIME_TYPES = ['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'];

const fileFilter = (req, file, cb) => {
  if (ALLOWED_MIME_TYPES.includes(file.mimetype)) {
    cb(null, true);
  } else {
    cb(new Error('Only PNG, JPEG, SVG, or WEBP images are allowed.'));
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
  upload.single(fieldName)(req, res, (err) => {
    if (!err) return next();

    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError('File is too large. Maximum size is 5MB.', 400, 'VALIDATION_ERROR'));
    }

    return next(new AppError(err.message, 400, 'VALIDATION_ERROR'));
  });
};

// Same handling, multiple files under one field name (e.g. reference
// images for creative generation) — kept separate from uploadSingle rather
// than parameterizing it, since the multer .single()/.array() call shape
// genuinely differs, not just the count.
const uploadMultiple = (fieldName, maxCount = 5) => (req, res, next) => {
  upload.array(fieldName, maxCount)(req, res, (err) => {
    if (!err) return next();

    if (err instanceof multer.MulterError && err.code === 'LIMIT_FILE_SIZE') {
      return next(new AppError('One or more files are too large. Maximum size is 5MB each.', 400, 'VALIDATION_ERROR'));
    }
    if (err instanceof multer.MulterError && err.code === 'LIMIT_UNEXPECTED_FILE') {
      return next(new AppError(`Too many files. Maximum is ${maxCount}.`, 400, 'VALIDATION_ERROR'));
    }

    return next(new AppError(err.message, 400, 'VALIDATION_ERROR'));
  });
};

module.exports = { uploadSingle, uploadMultiple };
