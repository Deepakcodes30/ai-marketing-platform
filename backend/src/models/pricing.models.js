// Versioned configuration and append-only records. Rows are never edited or deleted by the application: a change is a new row.
module.exports = (sequelize, D) => {
  const refuse = () => { throw new Error('This record is append-only: add a new one instead.'); };
  const define = (name, tableName, attributes) => sequelize.define(name, { id: { type: D.INTEGER, primaryKey: true, autoIncrement: true }, ...attributes }, {
    tableName, underscored: true, timestamps: true, updatedAt: false,
    hooks: { beforeUpdate: refuse, beforeDestroy: refuse, beforeBulkUpdate: refuse, beforeBulkDestroy: refuse, beforeUpsert: refuse },
  });
  const I = D.INTEGER; const J = D.JSON; const W = D.DATE; const s = (n) => D.STRING(n);
  const version = { effectiveFrom: W, source: s(20), createdBy: I };
  const attempt = { type: I, allowNull: false, defaultValue: 0 }; // 1, 2... when an earlier entry of the same thing was withdrawn; unique in the database
  return {
    PlanVersion: define('PlanVersion', 'plan_versions', { planId: I, planSlug: s(60), pricePaise: I, monthlyCredits: I, trialDays: I, limits: J, features: J, termOptions: J, isActive: D.BOOLEAN, ...version }),
    PlanVersionEvent: define('PlanVersionEvent', 'plan_version_events', { versionId: I, event: s(10), actorUserId: I }),
    PriceVersionEvent: define('PriceVersionEvent', 'price_version_events', { kind: s(10), versionId: I, event: s(10), actorUserId: I }),
    ActionPriceVersion: define('ActionPriceVersion', 'action_price_versions', { actionKey: s(80), credits: I, unit: s(20), label: s(120), isActive: D.BOOLEAN, ...version }),
    PackVersion: define('PackVersion', 'pack_versions', { packId: I, slug: s(60), credits: I, pricePaise: I, isActive: D.BOOLEAN, ...version }),
    CreditPolicyVersion: define('CreditPolicyVersion', 'credit_policy_versions', { policies: J, ...version }),
    SubscriptionTerm: define('SubscriptionTerm', 'subscription_terms', { organizationId: I, planId: I, planVersionId: I, paymentId: I, monthlyCredits: I, pricePaise: I, months: I, limits: J, features: J, actionCosts: J, startsAt: W, endsAt: W, source: s(20) }),
    ProviderRateVersion: define('ProviderRateVersion', 'provider_rate_versions', { provider: s(40), model: s(160), rates: J, currency: s(3), sourceRef: s(300), attempt, ...version }),
    FxRateVersion: define('FxRateVersion', 'fx_rate_versions', { base: s(3), quote: s(3), rate: D.DECIMAL(14, 6), sourceRef: s(300), attempt, ...version }),
    ProviderInvoice: define('ProviderInvoice', 'provider_invoices', { provider: s(40), periodStart: D.DATEONLY, periodEnd: D.DATEONLY, amountMicros: D.BIGINT, currency: s(3), invoiceRef: s(120), attempt, createdBy: I }),
    AdminAuditLog: define('AdminAuditLog', 'admin_audit_log', { actorUserId: I, actorLabel: s(120), actorRole: s(30), action: s(80), entityType: s(40), entityId: s(120), previousValue: J, newValue: J, reason: s(500), ip: s(64), session: J, organizationId: I, targetUserId: I }),
    PricingShadowDiff: define('PricingShadowDiff', 'pricing_shadow_diffs', { organizationId: I, actionKey: s(80), currentCredits: I, resolvedCredits: I, explanation: s(60) }),
  };
};
