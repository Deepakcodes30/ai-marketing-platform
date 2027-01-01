// The photos people upload to guide a picture: their product, a model's face, a style, a layout. They can show real people and unreleased products, so they are
// private: kept outside the public folder, read by the server itself when a picture is made, and shown only through a signed link that runs out.
//
// A saved photo is written down as "private:<storage key>", and its key names the business that owns it. Every read and every link checks that owner.
// Photos saved before this was so have a public address in their row. They are moved on first use, and all of them by secureAll() when the server starts.
const sharp = require('sharp');
const { Op, where: whereFn, cast, col } = require('sequelize');
const { Creative, Carousel } = require('../models');
const AppError = require('../errors/AppError');
const storage = require('./storage');
const { buildDisplayUrl } = require('./privateAsset.service');
const { randomFilenameToken } = require('../utils/randomFilename.util');
const { FOLDER, ownerOf } = require('../utils/referenceKey.util');

const MARK = 'private:';
// .../uploads/creative-references/reference-12-<token>-0.png (this server) or .../ai-marketing-platform/creative-references/reference-12-<token>-0.png (Cloudinary)
const OLD = new RegExp(`https?://[^"\\s]*/(uploads|ai-marketing-platform)/${FOLDER}/(reference-(\\d+)-[\\w-]+)\\.(\\w+)(?:\\?[^"\\s]*)?`);
const OLD_NAME = /^reference-(\d+)-[\w-]+\.\w+$/;
const gone = () => new AppError('A saved reference photo could not be read. Upload it again.', 502, 'IMAGE_FETCH_ERROR');

// A saved reference -> where it lives, or null when it is not one of these (a catalogue photo of the business has an ordinary address).
const locate = (ref) => {
  const text = String(ref || '');
  if (text.startsWith(MARK)) { const key = text.slice(MARK.length); return { key, owner: ownerOf(key) }; }
  const m = new RegExp(`^${OLD.source}$`).exec(text);
  if (!m) return null;
  const [, kind, name, owner, ext] = m;
  return kind === 'uploads'
    ? { key: `${FOLDER}/${owner}/${name}.${ext}`, from: `${FOLDER}/${name}.${ext}`, owner: Number(owner) }
    : { key: `ai-marketing-platform/${FOLDER}/${owner}/${name}`, from: `ai-marketing-platform/${FOLDER}/${name}`, owner: Number(owner) };
};
const owned = (organizationId, ref) => {
  const found = locate(ref);
  if (found && found.owner !== Number(organizationId)) throw new AppError('Reference photo not found.', 404, 'NOT_FOUND');
  return found;
};

const save = async (organizationId, buffer, mimeType, label) => {
  const { key } = await storage.saveFile(buffer, {
    folder: `${FOLDER}/${Number(organizationId)}`, filename: `reference-${Number(organizationId)}-${randomFilenameToken()}-${label}.${String(mimeType || '').split('/')[1] || 'png'}`, private: true,
  });
  return `${MARK}${key}`;
};

// -> { buffer, mimeType }, or null when `ref` is an ordinary address the caller fetches itself
const read = async (organizationId, ref) => {
  const found = owned(organizationId, ref);
  if (!found) return null;
  const provider = storage.providerOf(found.key);
  let buffer;
  try {
    if (found.from) await provider.moveToPrivate(found.from, found.key);
    buffer = await provider.readPrivate(found.key);
  } catch (err) { throw gone(); }
  if (!buffer) throw gone();
  const { format } = await sharp(buffer).metadata().catch(() => ({}));
  return { buffer, mimeType: `image/${format || 'jpeg'}` };
};

// The address a browser may open: a signed link for a private photo, an ordinary address as it is.
const show = (organizationId, ref) => {
  const found = locate(ref);
  if (!found) return ref || null;
  return found.owner === Number(organizationId) ? buildDisplayUrl(organizationId, found.key) : null;
};

// ---- deleting ------------------------------------------------------------------------------------------------------------------------------------------------
const COLUMNS = { creative: [Creative, ['referenceImageUrls', 'referenceManifest']], carousel: [Carousel, ['plan']] };
const asText = (Model, column) => cast(col(Model.rawAttributes[column].field || column), 'CHAR');
const stringsIn = (value) => (typeof value === 'string' ? [value] : value && typeof value === 'object' ? Object.values(value).flatMap(stringsIn) : []);

// Call after the row of a deleted creative or carousel is gone. Deletes the photos uploaded for it, except one that another picture of the business still uses
// (the candidates made together share their photos). Catalogue photos and other businesses' photos are never touched. The deletion the person asked for has
// already happened, so a photo that could not be deleted is logged and not an error for them. -> number of photos deleted
const removeUnused = async (organizationId, row) => {
  const found = new Map();
  for (const text of Object.values(COLUMNS).flatMap(([, columns]) => columns).flatMap((c) => stringsIn(row[c]))) {
    const photo = locate(text);
    if (photo && photo.owner === Number(organizationId)) found.set(photo.key, { ...found.get(photo.key), ...photo });
  }
  let removed = 0;
  for (const photo of found.values()) {
    try {
      const name = photo.key.split('/').pop().replace(/\.\w+$/, ''); // the same in the old address and the new one
      let used = 0;
      for (const [Model, columns] of Object.values(COLUMNS)) used += await Model.count({ where: { organizationId, [Op.or]: columns.map((c) => whereFn(asText(Model, c), { [Op.like]: `%${name}%` })) } });
      if (used) continue;
      const provider = storage.providerOf(photo.key);
      await provider.removePrivate(photo.key);
      if (photo.from) await provider.removePublic(photo.from);
      removed += 1;
    } catch (err) {
      console.error(JSON.stringify({ event: 'reference_photo_not_deleted', alert: true, organizationId: Number(organizationId), key: photo.key, error: String(err.message || err.http_code || 'unknown').slice(0, 200) }));
    }
  }
  return removed;
};

// Writes a photo back where it was. For candidates still being made when the first of them, and with it their shared photo, was deleted.
const putBack = async (organizationId, ref, buffer) => {
  const found = owned(organizationId, ref);
  const parts = found.key.replace(/^ai-marketing-platform\//, '').split('/');
  const filename = parts.pop();
  await storage.saveFile(buffer, { folder: parts.join('/'), filename, private: true });
};

// ---- moving what was saved before ----------------------------------------------------------------------------------------------------------------------------
const ROWS = Object.values(COLUMNS);
const oldRows = (Model, columns) => ({ [Op.or]: columns.map((c) => whereFn(asText(Model, c), { [Op.like]: `%/${FOLDER}/reference-%` })) });
const countOld = async () => { let n = 0; for (const [Model, columns] of ROWS) n += await Model.count({ where: oldRows(Model, columns) }); return n; };

// Safe to run any number of times, on several servers, and to stop half-way: a row changes only after its photo has moved, and a photo whose row has not changed
// yet is still found. -> { files, rows, left }: photos moved off this server's public folder, rows corrected, rows that could not be
const secureAll = async () => {
  const out = { files: 0, rows: 0, left: 0 };
  const local = storage.providerOf(FOLDER);
  for (const name of local.listPublic(FOLDER)) { // includes photos whose picture has since been deleted
    const m = OLD_NAME.exec(name);
    if (m && await local.moveToPrivate(`${FOLDER}/${name}`, `${FOLDER}/${m[1]}/${name}`)) out.files += 1;
  }
  const moved = new Map();
  const move = async (url) => {
    if (!moved.has(url)) {
      const to = locate(url);
      moved.set(url, await storage.providerOf(to.key).moveToPrivate(to.from, to.key).then((ok) => (ok ? `${MARK}${to.key}` : null)).catch((err) => { console.error('[reference-photos] could not move a photo:', err.message || err.http_code); return null; }));
    }
    return moved.get(url);
  };
  for (const [Model, columns] of ROWS) {
    for (let after = 0; ;) {
      const rows = await Model.findAll({ where: { id: { [Op.gt]: after }, ...oldRows(Model, columns) }, order: [['id', 'ASC']], limit: 100 });
      if (!rows.length) break;
      after = rows[rows.length - 1].id;
      for (const row of rows) {
        let failed = false;
        const values = {};
        for (const column of columns) {
          let text = JSON.stringify(row[column] ?? null);
          for (const url of new Set(text.match(new RegExp(OLD.source, 'g')) || [])) {
            const ref = await move(url);
            if (ref) text = text.split(JSON.stringify(url)).join(JSON.stringify(ref)); else failed = true;
          }
          values[column] = JSON.parse(text);
        }
        // not if somebody changed the row meanwhile: it is picked up next time
        const [done] = await Model.update(values, { where: { id: row.id, updatedAt: row.updatedAt }, silent: true });
        if (done && !failed) out.rows += 1; else out.left += 1;
      }
    }
  }
  return out;
};

const RETRY_MS = 30 * 60 * 1000;
const start = () => {
  const run = () => secureAll().then((r) => {
    if (r.files || r.rows || r.left) console.log(JSON.stringify({ event: 'reference_photos_secured', ...r }));
    if (r.left) setTimeout(run, RETRY_MS).unref();
  }).catch((err) => { console.error('[reference-photos]', err.message); setTimeout(run, RETRY_MS).unref(); });
  return run();
};

module.exports = { save, read, show, removeUnused, putBack, countOld, secureAll, start };
