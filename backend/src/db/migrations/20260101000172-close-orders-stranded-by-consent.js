'use strict';

// Migration 171 switched every store's reporting off, but left the orders that were still waiting to be reported as "pending"/"waiting". Nothing sends an order for a platform that is
// off, and the erase job leaves orders that are still waiting alone, so those orders kept the shopper's matching details (IP address, browser, hashed identifiers, ad-click ids,
// products) for ever, and the screen showed work that would never happen.
//
// This closes them: for each platform that is OFF (or whose store is no longer connected), an order still waiting for it becomes "skipped" with the reason, its next attempt is cleared,
// and, once an order is waiting for nothing, its personal details are erased (the notice promises "at once if sending is switched off"). It is safe to run on a database that never
// had the problem (it finds nothing), and it does NOT touch a platform that is on: an order waiting for a platform the owner has since confirmed stays as it is.
// Nothing is re-opened later: switching a platform on again reports only orders that arrive afterwards.
const PERSONAL = ['$.ip', '$.userAgent', '$.userData', '$.fbc', '$.googleClick', '$.googleUser', '$.items'];
const NOTE_OFF = (name) => `Sending to ${name} was switched off before this order was sent, so it was not reported.`;
const NOTE_GONE = 'The store was disconnected before this order was sent, so it was not reported.';

module.exports = {
  up: async (queryInterface) => {
    const q = (sql, replacements) => queryInterface.sequelize.query(sql, replacements ? { replacements } : undefined);
    const [ids] = await q(`SELECT o.id FROM store_orders o LEFT JOIN store_connections c ON c.id = o.store_connection_id
      WHERE (o.meta_status IN ('pending','waiting') AND (c.id IS NULL OR c.status <> 'connected' OR c.send_to_meta = 0))
         OR (o.google_status IN ('pending','waiting') AND (c.id IS NULL OR c.status <> 'connected' OR c.send_to_google = 0))`);
    if (!ids.length) return;
    for (const p of [{ s: 'meta_status', n: 'meta_note', t: 'meta_next_attempt_at', f: 'send_to_meta', name: 'Meta' }, { s: 'google_status', n: 'google_note', t: 'google_next_attempt_at', f: 'send_to_google', name: 'Google' }]) {
      await q(`UPDATE store_orders o LEFT JOIN store_connections c ON c.id = o.store_connection_id
        SET o.${p.s} = 'skipped', o.${p.t} = NULL,
            o.${p.n} = IF(c.id IS NULL OR c.status <> 'connected', ?, ?)
        WHERE o.${p.s} IN ('pending','waiting') AND (c.id IS NULL OR c.status <> 'connected' OR c.${p.f} = 0)`, [NOTE_GONE, NOTE_OFF(p.name)]);
    }
    // orders now waiting for nothing: erase the personal details (the order number, total, date and status stay)
    const has = PERSONAL.map(() => '?').join(', ');
    const chunk = 500;
    for (let i = 0; i < ids.length; i += chunk) {
      const part = ids.slice(i, i + chunk).map((r) => r.id);
      await q(`UPDATE store_orders SET signals = IF(JSON_CONTAINS_PATH(signals, 'one', '$.pageUrl'), JSON_OBJECT('pageUrl', JSON_UNQUOTE(JSON_EXTRACT(signals, '$.pageUrl'))), JSON_OBJECT())
        WHERE id IN (${part.map(() => '?').join(', ')}) AND meta_status NOT IN ('pending','waiting') AND google_status NOT IN ('pending','waiting') AND JSON_CONTAINS_PATH(signals, 'one', ${has})`, [...part, ...PERSONAL]);
    }
  },
  // The closed orders cannot be told apart from ones skipped for other reasons, and reopening them would resume sending what the owner switched off.
  down: async () => {},
};
