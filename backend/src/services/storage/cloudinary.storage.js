const cloudinary = require('cloudinary').v2;
const env = require('../../config/env');

cloudinary.config({
  cloud_name: env.storage.cloudinary.cloudName,
  api_key: env.storage.cloudinary.apiKey,
  api_secret: env.storage.cloudinary.apiSecret,
});

// saveFile(buffer, { folder, filename }) -> { url, key }
// Cloudinary handles resizing/format conversion later via URL params on
// the returned `url` — no extra code needed here for that.
const saveFile = async (buffer, { folder = 'misc', filename } = {}) => {
  const publicId = filename ? filename.replace(/\.[^/.]+$/, '') : undefined;

  return new Promise((resolve, reject) => {
    const uploadStream = cloudinary.uploader.upload_stream(
      {
        folder: `ai-marketing-platform/${folder}`,
        public_id: publicId,
        resource_type: 'auto', // was hardcoded to 'image' - broke video uploads
        overwrite: true,
      },
      (error, result) => {
        if (error) return reject(error);
        resolve({ url: result.secure_url, key: result.public_id });
      }
    );
    uploadStream.end(buffer);
  });
};

module.exports = { saveFile };
