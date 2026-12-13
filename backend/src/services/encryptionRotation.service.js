// Re-encrypting stored secrets under the current key, and checking that they can be read. Used by scripts/rotate-encryption-key.js and (the probe) at start-up.
// Never prints a secret, a key or a ciphertext: only table, column, row id and counts.
const { QueryTypes } = require('sequelize');
const { sequelize } = require('../models');
const enc = require('../utils/tokenEncryption.util');
const registry = require('../config/encryptedColumns');

const q = (name) => `\`${String(name).replace(/`/g, '')}\``;

// Walks every stored value once (in id order, in batches). With apply=false nothing is written. -> a summary; `done` is true only when, after this run, nothing is on an old key and nothing could not be read.
const rotate = async ({ apply = false, batch = 200, columns = registry, onProgress } = {}) => {
  const current = enc.currentKeyId();
  const out = { apply, currentKeyId: current, columns: [], totals: { rows: 0, onCurrent: 0, rewritten: 0, wouldRewrite: 0, unreadable: 0, changedMeanwhile: 0 }, byKey: {}, failures: [] };
  for (const { table, column } of columns) {
    const c = { table, column, rows: 0, onCurrent: 0, rewritten: 0, wouldRewrite: 0, unreadable: 0, changedMeanwhile: 0 };
    let last = 0;
    for (;;) {
      const rows = await sequelize.query(`SELECT id, ${q(column)} AS v FROM ${q(table)} WHERE id > ? AND ${q(column)} IS NOT NULL ORDER BY id LIMIT ?`, { replacements: [last, batch], type: QueryTypes.SELECT });
      if (!rows.length) break;
      for (const r of rows) {
        last = r.id; c.rows += 1;
        const before = enc.keyIdOf(r.v); out.byKey[before] = (out.byKey[before] || 0) + 1;
        if (before === current) { c.onCurrent += 1; continue; }
        let plain;
        try { plain = enc.decrypt(r.v); } catch (err) { c.unreadable += 1; out.failures.push({ table, column, id: r.id, key: before, reason: err.code || 'DECRYPT_FAILED' }); continue; }
        if (!apply) { c.wouldRewrite += 1; continue; }
        const next = enc.encrypt(plain);
        if (enc.decrypt(next) !== plain) { c.unreadable += 1; out.failures.push({ table, column, id: r.id, key: before, reason: 'VERIFY_FAILED' }); continue; } // never write something that does not read back
        // Only if the value is still the one we read: a token refreshed in the meantime is left alone (and picked up by the next run).
        const [res] = await sequelize.query(`UPDATE ${q(table)} SET ${q(column)} = ? WHERE id = ? AND ${q(column)} = ?`, { replacements: [next, r.id, r.v] });
        if (Number(res && res.affectedRows) > 0) c.rewritten += 1; else c.changedMeanwhile += 1;
      }
      if (onProgress) onProgress(c);
    }
    for (const k of Object.keys(out.totals)) out.totals[k] += c[k] || 0;
    out.columns.push(c);
  }
  const t = out.totals;
  out.done = apply ? t.unreadable === 0 && t.changedMeanwhile === 0 : t.wouldRewrite === 0 && t.unreadable === 0;
  return out;
};

// A few rows of each column, to notice at start-up the one mistake that silently breaks every connected account: the key was changed and the old one was not kept.
const probe = async ({ columns = registry, sample = 3 } = {}) => {
  const bad = [];
  for (const { table, column } of columns) {
    const rows = await sequelize.query(`SELECT id, ${q(column)} AS v FROM ${q(table)} WHERE ${q(column)} IS NOT NULL ORDER BY id DESC LIMIT ?`, { replacements: [sample], type: QueryTypes.SELECT });
    for (const r of rows) { try { enc.decrypt(r.v); } catch (err) { bad.push({ table, column, id: r.id, reason: err.code || 'DECRYPT_FAILED' }); } }
  }
  return { checked: columns.length, unreadable: bad };
};

module.exports = { rotate, probe, registry };
