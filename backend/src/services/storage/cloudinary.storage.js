const cloudinary = require('cloudinary').v2;
const env = require('../../config/env');

cloudinary.config({
  cloud_name: env.storage.cloudinary.cloudName,
  api_key: env.storage.cloudinary.apiKey,
  api_secret: env.storage.cloudinary.apiSecret,
});

// saveFile(buffer, { folder, filename, private }) -> { url, key, private }
// Cloudinary handles resizing/format conversion later via URL params on
// the returned `url` — no extra code needed here for that. Private
// files use Cloudinary's own "authenticated" delivery type - genuinely
// unfetchable without a valid signature, which getSignedUrl generates
// fresh (Cloudinary signed URLs are time-limited) rather than this
// function returning one long-lived signed URL up front.
const saveFile = async (buffer, { folder = 'misc', filename, private: isPrivate = false } = {}) => {
  const publicId = filename ? filename.replace(/\.[^/.]+$/, '') : undefined;

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: `ai-marketing-platform/${folder}`,
        public_id: publicId,
        resource_type: 'auto', // was hardcoded to 'image' - broke video uploads
        overwrite: true,
        type: isPrivate ? 'authenticated' : 'upload',
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({
          url: isPrivate ? null : result.secure_url,
          key: result.public_id,
          resourceType: result.resource_type,
          private: isPrivate,
        });
      }
    );
    uploadStream.end(buffer);
  });
};

// Generates a fresh, short-lived signed URL for a private asset - called
// on demand by the asset-serving route, not once at upload time, since
// Cloudinary's own signed URLs expire.
const getSignedUrl = (key, resourceType = 'image') =>
  cloudinary.url(key, {
    type: 'authenticated',
    resource_type: resourceType,
    sign_url: true,
  });

module.exports = { saveFile, getSignedUrl };
