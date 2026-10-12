#!/usr/bin/env node
// Credits and free accounts, from the server's command line. Every change is written to the credit ledger, so it can be explained later.
//   node scripts/billing-admin.js balance <orgId>
//   node scripts/billing-admin.js mode <orgId> <default|off|shadow|enforce>
//   node scripts/billing-admin.js comp <orgId> <planSlug> [--until 2026-12-31] [--note "why"]     free plan for testing/partners, no payment
//   node scripts/billing-admin.js revoke-comp <orgId>
//   node scripts/billing-admin.js grant <orgId> <credits> [--days 30] [--note "why"] --key <unique-key>   one-off credits (the key makes a re-run harmless)
//   node scripts/billing-admin.js debit <orgId> <credits> --key <unique-key> [--note "why"]
//   node scripts/billing-admin.js refund-hold <holdId> [--note "why"]
//   node scripts/billing-admin.js prices                       the price list
//   node scripts/billing-admin.js price <action> <credits>     change one price (marks it no longer provisional)
//   node scripts/billing-admin.js history <orgId> [--limit 30]
//   node scripts/billing-admin.js plan-price <planSlug> <rupees>   monthly price before GST, e.g. 999
//   node scripts/billing-admin.js pack-price <packSlug> <rupees>
//   node scripts/billing-admin.js overview <orgId>             plan, paid-through date and recent payments
//   node scripts/billing-admin.js sweep                        release stale holds and expire old credits now
require('dotenv').config();
const credits = require('../src/services/credit.service');
const billing = require('../src/services/billing.service');
const { sequelize } = require('../src/models');

const flag = (name) => { const i = process.argv.indexOf(`--${name}`); return i > -1 ? process.argv[i + 1] : undefined; };
const [cmd, a, b] = process.argv.slice(2).filter((x, i, all) => !x.startsWith('--') && !(i > 0 && all[i - 1] && all[i - 1].startsWith('--')));
const need = (v, what) => { if (v === undefined || v === '') throw new Error(`missing ${what} - see the usage at the top of this file`); return v; };
const intArg = (v, what) => { const n = Number(need(v, what)); if (!Number.isInteger(n)) throw new Error(`${what} must be a whole number`); return n; };

(async () => {
  switch (cmd) {
    case 'balance': console.log(JSON.stringify(await credits.balance(intArg(a, 'orgId')), null, 2)); break;
    case 'mode': console.log('mode:', await credits.setMode(intArg(a, 'orgId'), need(b, 'mode'))); break;
    case 'comp': console.log(await credits.setComp(intArg(a, 'orgId'), { planSlug: need(b, 'planSlug'), until: flag('until') || null, note: flag('note') || null })); break;
    case 'revoke-comp': console.log('revoked:', await credits.revokeComp(intArg(a, 'orgId'))); break;
    case 'grant': {
      const days = flag('days') ? Number(flag('days')) : null;
      const r = await credits.grant({ organizationId: intArg(a, 'orgId'), source: 'adjustment', amount: intArg(b, 'credits'), expiresAt: days ? new Date(Date.now() + days * 864e5) : null, idempotencyKey: `admin:${need(flag('key'), '--key')}`, note: flag('note') || 'admin grant' });
      console.log(r.created ? `granted (lot ${r.lot.id})` : 'already granted with that key - nothing changed');
      break;
    }
    case 'debit': console.log(await credits.debit({ organizationId: intArg(a, 'orgId'), amount: intArg(b, 'credits'), idempotencyKey: need(flag('key'), '--key'), note: flag('note') || 'admin debit' })); break;
    case 'refund-hold': console.log('refunded:', await credits.refund(intArg(a, 'holdId'), flag('note') || 'refunded by admin')); break;
    case 'prices': for (const p of await credits.prices()) console.log(`${p.action.padEnd(28)}${String(p.credits).padStart(6)}  ${p.provisional ? '(provisional)' : ''}  ${p.label}`); break;
    case 'price': { const r = await credits.setPrice(need(a, 'action'), intArg(b, 'credits')); console.log(`${r.actionKey} = ${r.credits}`); break; }
    case 'history': for (const t of await credits.history(intArg(a, 'orgId'), { limit: Number(flag('limit')) || 30 })) console.log(`${new Date(t.createdAt).toISOString()}  ${t.type.padEnd(7)}${String(t.amount).padStart(7)}  ${t.action || ''}  ${t.note || ''}`); break;
    case 'plan-price': await billing.setPlanPrice(need(a, 'planSlug'), Math.round(Number(need(b, 'rupees')) * 100)); console.log('price set'); break;
    case 'pack-price': await billing.setPackPrice(need(a, 'packSlug'), Math.round(Number(need(b, 'rupees')) * 100)); console.log('price set'); break;
    case 'overview': { const o = await billing.overview(intArg(a, 'orgId'), (await require('../src/models').OrganizationMember.findOne({ where: { organizationId: intArg(a, 'orgId') } })).userId); console.log(JSON.stringify({ plan: o.plan, subscription: o.subscription, profile: o.profile && { legalName: o.profile.legalName, stateCode: o.profile.stateCode }, payments: o.payments }, null, 2)); break; }
    case 'sweep': console.log({ releasedHolds: await credits.sweepStaleHolds(), expiredLots: await credits.sweepExpired(), billing: await billing.sweep() }); break;
    default: console.log('Unknown command. See the usage at the top of scripts/billing-admin.js.'); process.exitCode = 1;
  }
})().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => sequelize.close());
