// Storage without a disk. `save` answers for public files as each test wants; private ones (uploaded reference photos) are kept in memory and read back.
const storage = require('../../src/services/storage');
const real = { saveFile: storage.saveFile, readPrivate: storage.readPrivate, removePrivate: storage.removePrivate };

const fakeStorage = (save, { unreadable = () => false } = {}) => {
  const kept = new Map();
  storage.saveFile = async (buffer, options) => {
    if (!options.private) return save(buffer, options);
    const key = `${options.folder}/${options.filename}`;
    kept.set(key, buffer);
    return { url: null, key, private: true };
  };
  storage.readPrivate = async (key) => (unreadable(key) ? null : kept.get(key) || null);
  storage.removePrivate = async (key) => { kept.delete(key); };
  return kept;
};
const restoreStorage = () => Object.assign(storage, real);
module.exports = { fakeStorage, restoreStorage };
