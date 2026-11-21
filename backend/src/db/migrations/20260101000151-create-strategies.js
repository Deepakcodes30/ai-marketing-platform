'use strict';

// One versioned Strategy per business. Until now the marketing strategy and the content strategy were two separate lists that could disagree. A Strategy
// version is a full snapshot with both sections; generating either section saves a new version that keeps the other section as it was.
//
//   version            1, 2, 3 ... per business (never reused)
//   marketing_version  how many marketing strategies had been made by this version. It is the number older campaigns and plans were stamped with
//                      ("Strategy v3"), so those stamps keep their meaning without being rewritten.
//   content_version    the same count for the content section
//   section            which section this version added
//   origin             'migrated' for rows copied from the old tables below, 'generated' for everything made since
//
// The old tables (marketing_strategies, content_strategies) are NOT changed or emptied: they stay as an archive. Rolling back copies anything generated
// since back into them before this table is dropped.

const asText = (v) => (v == null ? null : typeof v === 'string' ? v : JSON.stringify(v));
const ts = (d) => new Date(d);

module.exports = {
  up: async (queryInterface, Sequelize) => {
    await queryInterface.createTable('strategies', {
      id: { type: Sequelize.INTEGER, primaryKey: true, autoIncrement: true },
      organization_id: { type: Sequelize.INTEGER, allowNull: false, references: { model: 'organizations', key: 'id' }, onDelete: 'CASCADE' },
      version: { type: Sequelize.INTEGER, allowNull: false },
      marketing_version: { type: Sequelize.INTEGER, allowNull: true },
      content_version: { type: Sequelize.INTEGER, allowNull: true },
      section: { type: Sequelize.ENUM('marketing', 'content'), allowNull: false },
      origin: { type: Sequelize.ENUM('migrated', 'generated'), allowNull: false, defaultValue: 'generated' },
      goal: { type: Sequelize.TEXT, allowNull: true },
      marketing: { type: Sequelize.JSON, allowNull: true },
      content: { type: Sequelize.JSON, allowNull: true },
      marketing_at: { type: Sequelize.DATE, allowNull: true },
      content_at: { type: Sequelize.DATE, allowNull: true },
      created_at: { type: Sequelize.DATE, allowNull: false },
      updated_at: { type: Sequelize.DATE, allowNull: false },
    });
    await queryInterface.addIndex('strategies', ['organization_id', 'version'], { unique: true, name: 'ux_strategies_org_version' });

    // Replay each business's history in the order it happened, one version per old row.
    const q = (sql) => queryInterface.sequelize.query(sql, { type: Sequelize.QueryTypes.SELECT });
    const marketing = await q('SELECT id, organization_id, goal, strategy, created_at FROM marketing_strategies');
    const content = await q('SELECT id, organization_id, strategy, created_at FROM content_strategies');
    const byOrg = new Map();
    const push = (org, item) => { if (!byOrg.has(org)) byOrg.set(org, []); byOrg.get(org).push(item); };
    marketing.forEach((r) => push(r.organization_id, { kind: 'marketing', at: ts(r.created_at), id: r.id, goal: r.goal, data: r.strategy }));
    content.forEach((r) => push(r.organization_id, { kind: 'content', at: ts(r.created_at), id: r.id, data: r.strategy }));

    const rows = [];
    for (const [orgId, items] of byOrg) {
      items.sort((a, b) => a.at - b.at || (a.kind === b.kind ? a.id - b.id : a.kind === 'marketing' ? -1 : 1));
      let cur = { marketing: null, content: null, goal: null, marketingAt: null, contentAt: null };
      let mCount = 0; let cCount = 0;
      items.forEach((it, i) => {
        if (it.kind === 'marketing') { cur = { ...cur, marketing: it.data, goal: it.goal, marketingAt: it.at }; mCount += 1; } else { cur = { ...cur, content: it.data, contentAt: it.at }; cCount += 1; }
        rows.push({
          organization_id: orgId, version: i + 1, marketing_version: mCount || null, content_version: cCount || null, section: it.kind, origin: 'migrated',
          goal: cur.goal, marketing: asText(cur.marketing), content: asText(cur.content), marketing_at: cur.marketingAt, content_at: cur.contentAt, created_at: it.at, updated_at: it.at,
        });
      });
    }
    for (let i = 0; i < rows.length; i += 200) await queryInterface.bulkInsert('strategies', rows.slice(i, i + 200));
  },

  down: async (queryInterface, Sequelize) => {
    const generated = await queryInterface.sequelize.query("SELECT organization_id, section, goal, marketing, content, created_at FROM strategies WHERE origin = 'generated' ORDER BY id", { type: Sequelize.QueryTypes.SELECT });
    for (const r of generated) {
      if (r.section === 'marketing') await queryInterface.bulkInsert('marketing_strategies', [{ organization_id: r.organization_id, goal: r.goal || '', strategy: asText(r.marketing), created_at: r.created_at, updated_at: r.created_at }]);
      else await queryInterface.bulkInsert('content_strategies', [{ organization_id: r.organization_id, strategy: asText(r.content), created_at: r.created_at, updated_at: r.created_at }]);
    }
    await queryInterface.dropTable('strategies');
  },
};
