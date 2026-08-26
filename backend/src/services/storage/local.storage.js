const fs = require('fs');
const path = require('path');
const env = require('../../config/env');

const UPLOADS_ROOT = path.join(__dirname, '..', '..', '..', 'uploads');

// saveFile(buffer, { folder, filename }) -> { url, key }
// Every storage provider implements this same signature — see
// storage/index.js for how the active one is selected.
const saveFile = async (buffer, { folder = 'misc', filename } = {}) => {
  const dir = path.join(UPLOADS_ROOT, folder);
  fs.mkdirSync(dir, { recursive: true });

  const filePath = path.join(dir, filename);
  fs.writeFileSync(filePath, buffer);

  const key = `${folder}/${filename}`;
  return { url: `${env.appUrl}/uploads/${key}`, key };
};

module.exports = { saveFile };
