// What every reference picture IS. A product photo defines the product; nothing else may. Pure functions: no I/O.
const ROLES = ['product_identity', 'brand_style', 'model_identity', 'scene', 'layout'];
const EDIT_BASE = 'edit_base'; // internal only: the current picture, during a revision

const RULES = {
  product_identity: { label: 'PRODUCT IDENTITY', preserveIdentity: true, allow: 'You may change lighting, viewing angle, scale and position. NEVER change its packaging, label, logo, printed text, colours, shape or proportions.' },
  model_identity: { label: 'MODEL IDENTITY', preserveIdentity: true, allow: 'Keep this adult person\'s face and appearance. Pose, wardrobe and setting may change. Take no product from this picture.' },
  brand_style: { label: 'BRAND STYLE ONLY', preserveIdentity: false, allow: 'Borrow only the palette, light, mood and finish. Do NOT copy its objects, products, packaging, people or text.' },
  scene: { label: 'SCENE ONLY', preserveIdentity: false, allow: 'Use only as the environment and atmosphere. Ignore any product or person in it.' },
  layout: { label: 'LAYOUT ONLY', preserveIdentity: false, allow: 'Use only the arrangement and empty space. Ignore what it depicts.' },
  edit_base: { label: 'IMAGE TO EDIT', preserveIdentity: false, allow: 'Apply only the requested change. Where it differs from a PRODUCT IDENTITY picture, the product identity picture is correct.' },
};

// Who keeps a place when the model cannot take them all. The first product photo always comes first.
const rank = (entry, firstProduct) => (entry === firstProduct ? 0 : { edit_base: 1, model_identity: 2, brand_style: 3, scene: 4, layout: 5, product_identity: 6 }[entry.role]);

const entry = ({ role, sourceUrl = null, mimeType = null, productId = null, buffer }, i) => ({
  referenceId: `ref-${i + 1}`, role, productId: role === 'product_identity' ? productId : null, sourceUrl, mimeType,
  preserveIdentity: RULES[role].preserveIdentity, allowedModifications: RULES[role].allow, buffer,
});

// items -> { used: [entries, in the order sent], manifest: [every entry, without bytes, with included / excludedReason] }
const buildManifest = (items, { limit = 3, excluded = [] } = {}) => {
  const all = items.map(entry);
  const firstProduct = all.find((e) => e.role === 'product_identity');
  const ordered = [...all].sort((a, b) => rank(a, firstProduct) - rank(b, firstProduct));
  const used = ordered.slice(0, limit);
  const strip = ({ buffer, ...rest }) => rest;
  const manifest = [
    ...used.map((e) => ({ ...strip(e), included: true, excludedReason: null })),
    ...ordered.slice(limit).map((e) => ({ ...strip(e), included: false, excludedReason: `The image model accepts ${limit} reference images, and ${e.role === 'product_identity' ? 'this extra product photo' : 'this image'} had the lowest priority.` })),
    ...excluded.map((x, i) => ({ ...strip(entry(x, all.length + i)), included: false, excludedReason: x.reason })),
  ];
  return { used, manifest };
};

const labelFor = (e, i) => `Image ${i + 1} is ${RULES[e.role].label}. ${RULES[e.role].allow}`;

const referenceBlock = (used) => {
  if (!used.length) return '';
  const lines = used.map(labelFor);
  if (used.some((e) => e.role === 'product_identity')) {
    lines.push('PRODUCT IDENTITY OVERRIDES everything else. If the composition, style, layout or scene would require altering the product, change the composition and keep the product exact.');
  }
  return `REFERENCE IMAGES, in the order attached:\n${lines.join('\n')}`;
};

module.exports = { ROLES, EDIT_BASE, RULES, buildManifest, referenceBlock, labelFor };
