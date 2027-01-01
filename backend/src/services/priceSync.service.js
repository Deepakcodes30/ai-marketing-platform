// Makes the database match config/creditPrices.json. Comparing never writes; applying is all or nothing. Rows the file does not mention are left alone.
const { sequelize, CreditAction, Plan, CreditPack } = require('../models');
const { managedPlanSlugs } = require('./pricing/apply');
const { managedKeys } = require('./pricing/kinds');

const positive = (n) => Number.isInteger(n) && n > 0;

const validate = (file) => {
  const errors = [];
  const need = (ok, what) => { if (!ok) errors.push(`${what} must be a positive whole number`); };
  if (!file?.actions || !Object.keys(file.actions).length) errors.push('"actions" is missing');
  for (const [k, a] of Object.entries(file?.actions || {})) need(positive(a.credits), `actions.${k}.credits`);
  for (const [k, p] of Object.entries(file?.plans || {})) {
    need(positive(p.monthlyCredits), `plans.${k}.monthlyCredits`);
    if (p.pricePaise !== undefined) need(positive(p.pricePaise), `plans.${k}.pricePaise`);
  }
  for (const [k, p] of Object.entries(file?.packs || {})) { need(positive(p.credits), `packs.${k}.credits`); need(positive(p.pricePaise), `packs.${k}.pricePaise`); }
  return errors;
};

// -> { changes: [{ table, key, field, from, to }], errors: [], notInFile: [actionKey], managed: [plan, pack or action published in the Admin panel] }
const compare = async (file, options = {}) => {
  const errors = validate(file);
  if (errors.length) return { changes: [], errors, notInFile: [], managed: [] };
  const changes = [];
  const inPanel = await managedPlanSlugs();
  const inPanelBy = { pack: await managedKeys('pack'), action: await managedKeys('action') };
  const managed = [];
  const actions = new Map((await CreditAction.findAll(options)).map((a) => [a.actionKey, a]));
  for (const [key, want] of Object.entries(file.actions)) {
    const row = actions.get(key);
    if (row && inPanelBy.action.has(key)) { managed.push(key); continue; }
    if (!row) changes.push({ table: 'action', key, field: 'new', from: null, to: want.credits });
    else if (row.credits !== want.credits) changes.push({ table: 'action', key, field: 'credits', from: row.credits, to: want.credits });
  }
  for (const [table, Model, section, fields] of [['plan', Plan, file.plans, ['monthlyCredits', 'pricePaise']], ['pack', CreditPack, file.packs, ['credits', 'pricePaise']]]) {
    for (const [key, want] of Object.entries(section || {})) {
      const row = await Model.findOne({ where: { slug: key }, ...options });
      if (!row) { errors.push(`There is no ${table} "${key}" in the database`); continue; }
      if ((table === 'plan' ? inPanel : inPanelBy.pack).has(key)) { managed.push(key); continue; } // published in the Admin panel: the database is right, the file is old
      for (const field of fields) {
        if (want[field] !== undefined && row[field] !== want[field]) changes.push({ table, key, field, from: row[field], to: want[field] });
      }
    }
  }
  return { changes, errors, notInFile: [...actions.keys()].filter((k) => !file.actions[k]), managed };
};

const apply = async (file) => {
  // what paid businesses bought is on record before anything changes under them
  if (!validate(file).length) await require('./pricing/sync').run();
  return write(file);
};
const write = async (file) => sequelize.transaction(async (transaction) => {
  const result = await compare(file, { transaction });
  if (result.errors.length) return { ...result, applied: 0 };
  for (const c of result.changes) {
    if (c.table === 'action') {
      // a price set on purpose is no longer "provisional"
      if (c.field === 'new') await CreditAction.create({ actionKey: c.key, credits: c.to, label: file.actions[c.key].label, isActive: true, provisional: false }, { transaction });
      else await CreditAction.update({ credits: c.to, provisional: false }, { where: { actionKey: c.key }, transaction });
    } else {
      await (c.table === 'plan' ? Plan : CreditPack).update({ [c.field]: c.to }, { where: { slug: c.key }, transaction });
    }
  }
  return { ...result, applied: result.changes.length };
});

module.exports = { validate, compare, apply };
