// A previewed storyboard is only drawn with the inputs it was previewed with. The token covers the plan and everything that materially shapes the result,
// expires, and is checked on the server. It is not stored: the server recomputes it from what is submitted.
const crypto = require('crypto');
const env = require('../../config/env');

const TTL_MS = 30 * 60 * 1000;
const NOT_INPUTS = ['approvedPlan', 'storyboardSignature', 'referenceRoles']; // roles are bound per file below

const stable = (v) => {
  if (v instanceof Date) return JSON.stringify(v.toISOString());
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  if (v && typeof v === 'object') return `{${Object.keys(v).sort().filter((k) => v[k] !== undefined).map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
  return JSON.stringify(v ?? null);
};
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

// uploads: [{ role, file }] in upload order. productPhoto: the catalogue photo's bytes (null when unused or unreadable).
const fingerprint = ({ organizationId, params, plan, product, productPhoto, uploads, brandProfile }) => sha(stable({
  organizationId: Number(organizationId),
  plan,
  params: Object.fromEntries(Object.entries(params).filter(([k, v]) => !NOT_INPUTS.includes(k) && v !== '' && v !== null)),
  product: product ? { id: product.id, name: product.name, description: product.description, images: product.images, photo: productPhoto ? sha(productPhoto) : null } : null,
  references: uploads.map((u) => ({ role: u.role, hash: sha(u.file.buffer) })),
  brand: brandProfile ? { colors: brandProfile.brandColors, visualStyle: brandProfile.visualStyle, logoUrl: brandProfile.logoUrl } : null,
  settings: { slideImages: env.carousel.slideImages, composite: env.carousel.composite, imageModel: env.image.model },
}));

const mac = (expires, print) => crypto.createHmac('sha256', `storyboard:${env.jwt.accessSecret}`).update(`${expires}.${print}`).digest('hex');
const sign = (inputs, now = Date.now()) => `${now + TTL_MS}.${mac(now + TTL_MS, fingerprint(inputs))}`;

// -> null when valid, otherwise 'expired' or 'mismatch'
const check = (token, inputs, now = Date.now()) => {
  const [expires, given] = String(token || '').split('.');
  const expected = Buffer.from(mac(Number(expires), fingerprint(inputs)));
  const actual = Buffer.from(given || '');
  if (actual.length !== expected.length || !crypto.timingSafeEqual(actual, expected)) return 'mismatch';
  return Number(expires) < now ? 'expired' : null;
};

module.exports = { TTL_MS, fingerprint, sign, check };
