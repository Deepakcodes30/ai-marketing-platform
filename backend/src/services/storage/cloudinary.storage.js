const cloudinary = require('cloudinary').v2;
const axios = require('axios');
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

// The bytes of a private picture, for the server's own use.
const readPrivate = async (key) => Buffer.from((await axios.get(getSignedUrl(key, 'image'), { responseType: 'arraybuffer', timeout: 10000 })).data);

// Turns a public picture into an authenticated one. Its old address stops working, also on Cloudinary's delivery network (`invalidate`).
// True when it is private now (also if it already was); false when there is no such picture.
const moveToPrivate = async (publicKey, privateKey) => {
  try {
    await cloudinary.uploader.rename(publicKey, privateKey, { resource_type: 'image', type: 'upload', to_type: 'authenticated', invalidate: true });
    return true;
  } catch (err) {
    const private_ = await cloudinary.api.resource(privateKey, { resource_type: 'image', type: 'authenticated' }).then(() => true, () => false);
    if (private_) return true;
    if ((err.http_code || err.error?.http_code) === 404) return false;
    throw err;
  }
};

// Deletes a picture, also from Cloudinary's delivery network. One that is not there is fine.
const destroy = async (key, type) => {
  const { result } = await cloudinary.uploader.destroy(key, { resource_type: 'image', type, invalidate: true });
  if (!['ok', 'not found'].includes(result)) throw new Error(`Cloudinary answered "${result}"`);
};
const removePrivate = (key) => destroy(key, 'authenticated');
const removePublic = (key) => destroy(key, 'upload');

module.exports = { saveFile, getSignedUrl, readPrivate, moveToPrivate, removePrivate, removePublic };
