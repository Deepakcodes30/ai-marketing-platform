const fs = require('fs');
const path = require('path');
const env = require('../../config/env');

const UPLOADS_ROOT = path.join(__dirname, '..', '..', '..', 'uploads');
const PRIVATE_ROOT = path.join(__dirname, '..', '..', '..', 'private-uploads');

// saveFile(buffer, { folder, filename, private }) -> { url, key, private }
// Every storage provider implements this same signature — see
// storage/index.js for how the active one is selected. Private files
// are saved outside the publicly-served /uploads tree entirely, so
// there's no static route that could ever serve them directly - only
// the signed asset-serving route (see assetSigning.util.js and its
// route) can read from PRIVATE_ROOT.
const saveFile = async (buffer, { folder = 'misc', filename, private: isPrivate = false } = {}) => {
  const root = isPrivate ? PRIVATE_ROOT : UPLOADS_ROOT;
  const dir = path.join(root, folder);
  fs.mkdirSync(dir, { recursive: true });

  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, buffer);

  const key = `${folder}/${filename}`;
  if (isPrivate) {
    return { url: null, key, private: true };
  }
  return { url: `${env.appUrl}/uploads/${key}`, key, private: false };
};

const readPrivateFile = (key) => {
  const filePath = path.join(PRIVATE_ROOT, key);
  // Defense in depth against a key containing "../" - resolve and
  // confirm the final path is still genuinely under PRIVATE_ROOT before
  // ever reading from disk.
  const resolved = path.resolve(filePath);
  if (!resolved.startsWith(path.resolve(PRIVATE_ROOT) + path.sep)) return null;
  if (!fs.existsSync(resolved)) return null;
  return fs.readFileSync(resolved);
};

const readPrivate = async (key) => readPrivateFile(key);

// Takes a file out of the public folder. True when it is private now (also if it already was); false when this server does not have it.
const moveToPrivate = async (publicKey, privateKey) => {
  const from = path.join(UPLOADS_ROOT, publicKey);
  const to = path.join(PRIVATE_ROOT, privateKey);
  if (!fs.existsSync(to)) {
    if (!fs.existsSync(from)) return false;
    fs.mkdirSync(path.dirname(to), { recursive: true });
    const part = `${to}.${process.pid}.part`; // the two folders may be on different disks: copied whole, then put in place in one step
    fs.copyFileSync(from, part);
    fs.renameSync(part, to);
  }
  fs.rmSync(from, { force: true });
  return true;
};
// Deletes a file from the private folder, or from the public one. One that is not there is fine.
const inside = (root, key) => { const full = path.resolve(root, key); if (!full.startsWith(path.resolve(root) + path.sep)) throw new Error('not a stored file'); return full; };
const removePrivate = async (key) => fs.rmSync(inside(PRIVATE_ROOT, key), { force: true });
const removePublic = async (key) => fs.rmSync(inside(UPLOADS_ROOT, key), { force: true });
const listPublic = (folder) => { const dir = path.join(UPLOADS_ROOT, folder); return fs.existsSync(dir) ? fs.readdirSync(dir) : []; };

module.exports = { saveFile, readPrivateFile, readPrivate, moveToPrivate, removePrivate, removePublic, listPublic };
