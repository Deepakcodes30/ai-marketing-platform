// The three other things the panel publishes, beside plans: what each action costs, the credit packs, and the credit rules. Each is a list of versions;
// for actions and packs there is also a live row that billing reads. Nothing here writes a version: see services/admin/credits.service.js.
const { Op, literal } = require('sequelize');
const m = require('../../models');

const KINDS = {
  action: {
    Model: () => m.ActionPriceVersion,
    where: (actionKey) => ({ actionKey }),
    keyOf: (v) => v.actionKey,
    entityType: 'action_price',
    liveRow: (v, options) => m.CreditAction.findByPk(v.actionKey, options),
    write: (row, v, options) => row.update({ credits: v.credits, isActive: v.isActive, provisional: false }, options),
  },
  pack: {
    Model: () => m.PackVersion,
    where: (packId) => ({ packId }),
    keyOf: (v) => v.packId,
    entityType: 'credit_pack',
    liveRow: (v, options) => m.CreditPack.findByPk(v.packId, options),
    write: (row, v, options) => row.update({ credits: v.credits, pricePaise: v.pricePaise, isActive: v.isActive }, options),
  },
  policy: {
    Model: () => m.CreditPolicyVersion,
    where: () => ({}),
    keyOf: () => 'credit_rules',
    entityType: 'credit_policy',
    // The rules are read straight from their versions, so there is no live row. Their very first version stands in for it, only to be locked. Not the newest: locking
    // the end of the table lets two people in at once, and the database then throws one of them out when both add a version.
    liveRow: (v, options) => m.CreditPolicyVersion.findOne({ order: [['id', 'ASC']], ...options }),
    write: async () => {},
  },
};

const noEvent = (kind, Model) => literal(`NOT EXISTS (SELECT 1 FROM price_version_events e WHERE e.kind = '${kind}' AND e.version_id = \`${Model.name}\`.\`id\`)`);
// Published changes that have neither applied nor been cancelled.
const pending = (kind, where = {}, options = {}) => {
  const Model = KINDS[kind].Model();
  return Model.findAll({ where: { source: 'admin', ...where, [Op.and]: [noEvent(kind, Model)] }, order: [['effectiveFrom', 'ASC'], ['id', 'ASC']], ...options });
};
const cancelledIds = async (kind, transaction) => (await m.PriceVersionEvent.findAll({ where: { kind, event: 'cancelled' }, attributes: ['versionId'], transaction })).map((e) => e.versionId);
// A `where` fragment that leaves cancelled versions out.
const live = async (kind, transaction) => {
  const ids = await cancelledIds(kind, transaction);
  return ids.length ? { id: { [Op.notIn]: ids } } : {};
};

module.exports = { KINDS, pending, cancelledIds, live };
