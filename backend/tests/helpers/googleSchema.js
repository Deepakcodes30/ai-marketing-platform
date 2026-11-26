// Checks what this platform sends to the Google Ads API against Google's OWN published definitions (tests/fixtures/google-ads-schema.json, built from the .proto files in
// github.com/googleapis/googleapis by scripts/build-google-schema.js). It answers "would Google even understand this request?":
//   - every field name exists on the message Google defines (a misspelled or removed field is the classic cause of a refused request),
//   - enum values are ones Google defines (and not UNSPECIFIED/UNKNOWN),
//   - values have the right kind (text, number, true/false, list, object), and only one member of a "oneof" group is set,
//   - nothing the API computes itself (output-only fields) is sent, and update masks name real, changeable fields,
//   - resource names point at the right kind of resource (a campaign field holding a budget name is wrong),
//   - GAQL queries select fields that exist, and compare enum fields with real enum values.
// It does NOT know Google's business rules (budget minimums, policy review, account settings): only a real account can tell us those.
const schema = require('../fixtures/google-ads-schema.json');

const PKG = schema.package;
const M = schema.messages;
const E = schema.enums;

const snake = (s) => s.replace(/([A-Z])/g, '_$1').toLowerCase().replace(/^_/, '');
const camel = (s) => s.replace(/_([a-z0-9])/g, (_, c) => c.toUpperCase());
const upperFirst = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const lowerFirst = (s) => s.charAt(0).toLowerCase() + s.slice(1);
const short = (name) => name.slice(name.lastIndexOf('.') + 1);

// camelCase / snake_case lookup for every message, built once
const lookups = new Map();
const fieldsOf = (type) => {
  if (!lookups.has(type)) {
    const map = new Map();
    for (const [name, def] of Object.entries(M[type] || {})) { map.set(name, name); map.set(camel(name), name); }
    lookups.set(type, map);
  }
  return lookups.get(type);
};

const editDistance = (a, b) => {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j += 1) d[0][j] = j;
  for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
};
const suggest = (key, type) => {
  const names = [...new Set([...fieldsOf(type).values()])];
  const k = snake(key);
  const best = names.map((n) => [n, editDistance(k, n)]).sort((x, y) => x[1] - y[1])[0];
  return best && best[1] <= 3 ? ` Did you mean "${camel(best[0])}"?` : '';
};

const plural = (name) => (/Criterion$/.test(name) ? name.replace(/Criterion$/, 'Criteria') : /[^aeiou]y$/.test(name) ? `${name.slice(0, -1)}ies` : `${name}s`);
const collectionOf = (resourceType) => lowerFirst(plural(resourceType));

const INT = /^-?\d+$/;
const NUM = /^-?\d+(\.\d+)?([eE][-+]?\d+)?$/;
const scalarProblem = (type, v) => {
  switch (type) {
    case 'string': return typeof v === 'string' ? null : 'must be text';
    case 'bytes': return typeof v === 'string' ? null : 'must be base64 text';
    case 'bool': return typeof v === 'boolean' ? null : 'must be true or false';
    case 'int32': case 'uint32': case 'sint32': case 'fixed32': case 'sfixed32':
    case 'int64': case 'uint64': case 'sint64': case 'fixed64': case 'sfixed64':
      return (Number.isInteger(v) || (typeof v === 'string' && INT.test(v))) ? null : 'must be a whole number';
    case 'double': case 'float': return (typeof v === 'number' || (typeof v === 'string' && NUM.test(v))) ? null : 'must be a number';
    default: return null;
  }
};

// Google's own definitions mark Asset.image_asset "output only", yet uploading an image means sending image_asset.data, which the same file calls "mutate only" (common/asset_types.proto).
// That is the documented way to create an image asset, so it is not flagged.
const OUTPUT_ONLY_BUT_WRITABLE = new Set([`${PKG}.resources.Asset.image_asset`]);

// mode: 'create' | 'update' | null (a plain request message). Collects human-readable problems into out.
const walk = (type, value, where, mode, out) => {
  const def = M[type];
  if (!def) return;
  if (value === null || typeof value !== 'object' || Array.isArray(value)) { out.push(`${where}: must be an object (${short(type)})`); return; }
  const fields = fieldsOf(type);
  const oneofs = new Map();
  for (const [key, v] of Object.entries(value)) {
    if (v === undefined || v === null) continue;
    const name = fields.get(key);
    if (!name) { out.push(`${where}.${key}: Google's ${short(type)} has no field "${key}".${suggest(key, type)}`); continue; }
    const f = def[name];
    const at = `${where}.${key}`;
    if (f.one && !f.one.startsWith('_')) { if (!oneofs.has(f.one)) oneofs.set(f.one, []); oneofs.get(f.one).push(key); }
    if (f.o && mode && !OUTPUT_ONLY_BUT_WRITABLE.has(`${type}.${name}`)) out.push(`${at}: is output-only (Google computes it); sending it is refused or ignored.`);
    // which part of an Operation we are inside decides create/update rules below it
    const childMode = /Operation$/.test(type) ? (name === 'create' ? 'create' : name === 'update' ? 'update' : null) : mode;
    if (f.map) { if (typeof v !== 'object' || Array.isArray(v)) out.push(`${at}: must be an object (a map)`); continue; }
    const items = f.r ? v : [v];
    if (f.r && !Array.isArray(v)) { out.push(`${at}: must be a list`); continue; }
    if (!f.r && Array.isArray(v)) { out.push(`${at}: must be a single value, not a list`); continue; }
    items.forEach((item, i) => {
      const itemAt = f.r ? `${at}[${i}]` : at;
      if (f.k === 'm') {
        if (f.t === 'google.protobuf.FieldMask') { if (typeof item !== 'string') out.push(`${itemAt}: must be a comma-separated text`); else checkMask(type, value, item, itemAt, out); return; }
        if (!M[f.t]) return; // a well-known type we do not model
        walk(f.t, item, itemAt, childMode, out);
      } else if (f.k === 'e') {
        const names = E[f.t] || [];
        if (typeof item === 'number') { if (!Number.isInteger(item)) out.push(`${itemAt}: must be an enum name`); return; }
        if (typeof item !== 'string' || !names.includes(item)) out.push(`${itemAt}: "${item}" is not a value of ${short(f.t.replace(/\.[^.]+$/, ''))}. Google defines: ${names.filter((n) => !/^(UNSPECIFIED|UNKNOWN)$/.test(n)).join(', ')}`);
        else if (/^(UNSPECIFIED|UNKNOWN)$/.test(item)) out.push(`${itemAt}: "${item}" is not a usable value; Google refuses it.`);
      } else {
        const p = scalarProblem(f.t, item);
        if (p) out.push(`${itemAt}: ${p} (got ${typeof item === 'string' ? `"${item}"` : JSON.stringify(item)})`);
        else if (f.ref && typeof item === 'string' && /\//.test(item)) checkResourceName(f.ref, item, itemAt, out);
      }
    });
  }
  for (const [one, keys] of oneofs) if (keys.length > 1) out.push(`${where}: only one of ${keys.join(', ')} may be set (they are alternatives in "${one}").`);
  if (mode === 'create') {
    for (const [name, f] of Object.entries(def)) if (f.q && !f.o && value[name] === undefined && value[camel(name)] === undefined) out.push(`${where}: "${camel(name)}" is required by Google.`);
  }
};

// "customers/123/campaignBudgets/456" for a field that refers to a CampaignBudget; geoTargetConstants/2356 has no customer part.
const checkResourceName = (refType, value, at, out) => {
  const parts = value.split('/');
  if (parts.length < 2) return;
  const collection = parts[parts.length - 2];
  const expected = collectionOf(refType);
  if (collection !== expected) out.push(`${at}: "${value}" is a ${collection} name, but Google expects a ${refType} name here (…/${expected}/<id>).`);
};

// an update's mask names the fields to change. Naming a field that does not exist, or that cannot be changed, is refused; a field set but missing from the mask is silently NOT changed.
const checkMask = (opType, op, mask, at, out) => {
  const resType = opType.replace(/\.services\.(\w+)Operation$/, `.resources.$1`);
  if (!M[resType] || !op.update) return;
  const paths = mask.split(',').map((p) => p.trim()).filter(Boolean);
  const inMask = new Set();
  for (const p of paths) {
    let t = resType; let ok = true;
    const segs = p.split('.');
    segs.forEach((seg, i) => {
      if (!ok) return;
      const fname = fieldsOf(t).get(seg);
      if (!fname) { out.push(`${at}: mask path "${p}" - ${short(t)} has no field "${seg}".${suggest(seg, t)}`); ok = false; return; }
      const f = M[t][fname];
      if (f.i && i === segs.length - 1) out.push(`${at}: mask path "${p}" is immutable; Google refuses to change it after creation.`);
      if (f.o) out.push(`${at}: mask path "${p}" is output-only.`);
      if (i < segs.length - 1) { if (f.k !== 'm') { out.push(`${at}: mask path "${p}" goes below "${seg}", which has no sub-fields.`); ok = false; } else t = f.t; }
    });
    inMask.add(snake(segs[0]));
  }
  for (const key of Object.keys(op.update)) {
    const name = fieldsOf(resType).get(key);
    if (name && name !== 'resource_name' && !inMask.has(name) && !paths.some((p) => snake(p).startsWith(`${name}.`))) out.push(`${at}: "${key}" is set in the update but is not in the update mask, so Google would silently NOT change it.`);
  }
};

// ---- requests -------------------------------------------------------------------------------------------------------------------------------------------------------
const serviceOperation = (service) => {
  const single = upperFirst(service).replace(/Criteria$/, 'Criterion').replace(/ies$/, 'y').replace(/s$/, '');
  return `${PKG}.services.${single}Operation`;
};
const REQUEST_KEYS = new Set(['operations', 'partialFailure', 'validateOnly', 'responseContentType', 'mutateOperations']);

const checkMutate = (service, body, out) => {
  if (service === 'googleAds') {
    for (const k of Object.keys(body || {})) if (!REQUEST_KEYS.has(k)) out.push(`request.${k}: Google's MutateGoogleAdsRequest has no field "${k}".`);
    (body.mutateOperations || []).forEach((op, i) => walk(`${PKG}.services.MutateOperation`, op, `mutateOperations[${i}]`, null, out));
    return;
  }
  const opType = serviceOperation(service);
  if (!M[opType]) { out.push(`${service}:mutate - Google has no operation type ${short(opType)} (service name "${service}" is not one this schema knows).`); return; }
  for (const k of Object.keys(body || {})) if (!REQUEST_KEYS.has(k) || k === 'mutateOperations') out.push(`request.${k}: Google's Mutate${upperFirst(service)}Request has no field "${k}".`);
  (body.operations || []).forEach((op, i) => {
    if (op && op.remove !== undefined) {
      if (typeof op.remove !== 'string') out.push(`operations[${i}].remove: must be a resource name (text)`);
      else { const res = short(opType).replace(/Operation$/, ''); checkResourceName(res, op.remove, `operations[${i}].remove`, out); }
      const extra = Object.keys(op).filter((k) => k !== 'remove'); if (extra.length) out.push(`operations[${i}]: a remove carries only "remove" (also had ${extra.join(', ')}).`);
      return;
    }
    walk(opType, op, `operations[${i}]`, null, out);
  });
};

// ---- GAQL -----------------------------------------------------------------------------------------------------------------------------------------------------------
const resourceByGaql = (() => {
  const m = new Map();
  for (const name of Object.keys(M)) {
    const rest = name.startsWith(`${PKG}.resources.`) ? name.slice(`${PKG}.resources.`.length) : null;
    if (rest && !rest.includes('.')) m.set(snake(rest), name);
  }
  m.set('metrics', `${PKG}.common.Metrics`);
  m.set('segments', `${PKG}.common.Segments`);
  return m;
})();

const stripStrings = (q) => q.replace(/'(?:[^'\\]|\\.)*'|"(?:[^"\\]|\\.)*"/g, "''");

// -> { problems, type } resolving a dotted GAQL field to the Google type it names (an enum type name for enum fields)
const resolveGaqlField = (dotted) => {
  const segs = dotted.split('.');
  const head = resourceByGaql.get(segs[0]);
  if (!head) return { problem: `"${segs[0]}" is not a Google Ads resource or metrics/segments (in "${dotted}").` };
  let t = head;
  for (let i = 1; i < segs.length; i += 1) {
    const fname = fieldsOf(t).get(segs[i]);
    if (!fname) return { problem: `"${dotted}": ${short(t)} has no field "${segs[i]}".${suggest(segs[i], t)}` };
    const f = M[t][fname];
    if (i === segs.length - 1) return { type: f.k === 'e' ? f.t : null, enum: f.k === 'e' };
    if (f.k !== 'm') return { problem: `"${dotted}": "${segs[i]}" has no sub-fields.` };
    t = f.t;
  }
  return { type: null, enum: false }; // just a resource, e.g. SELECT campaign
};

const checkGaql = (query, out) => {
  const clean = stripStrings(String(query || ''));
  const from = /\bFROM\s+([a-z_][a-z0-9_]*)/i.exec(clean);
  if (!from) { out.push('GAQL: no FROM clause'); return; }
  if (!resourceByGaql.has(from[1]) || ['metrics', 'segments'].includes(from[1])) out.push(`GAQL: "${from[1]}" is not a Google Ads resource you can query FROM.`);
  const seen = new Set();
  for (const m of clean.matchAll(/\b[a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+\b/g)) {
    if (seen.has(m[0])) continue; seen.add(m[0]);
    const r = resolveGaqlField(m[0]);
    if (r.problem) out.push(`GAQL: ${r.problem}`);
  }
  // enum comparisons: campaign.status != 'REMOVED', x IN ('A','B')
  for (const m of String(query).matchAll(/([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)\s*(?:=|!=)\s*'([^']*)'/g)) enumValue(m[1], [m[2]], out);
  for (const m of String(query).matchAll(/([a-z][a-z0-9_]*(?:\.[a-z][a-z0-9_]*)+)\s+(?:NOT\s+)?IN\s*\(([^)]*)\)/gi)) enumValue(m[1], [...m[2].matchAll(/'([^']*)'/g)].map((x) => x[1]), out);
};
const enumValue = (field, values, out) => {
  const r = resolveGaqlField(field);
  if (!r.enum) return;
  const names = E[r.type] || [];
  for (const v of values) if (!names.includes(v)) out.push(`GAQL: "${v}" is not a value of ${field}. Google defines: ${names.filter((n) => !/^(UNSPECIFIED|UNKNOWN)$/.test(n)).join(', ')}`);
};

// ---- the entry point the test fake calls for every request to googleads.googleapis.com ------------------------------------------------------------------------------
const stats = { requests: 0, mutates: 0, queries: 0 };
const checkRequest = (url, body) => {
  const out = [];
  const u = String(url);
  const mm = u.match(/\/customers\/[^/]+\/(\w+):mutate$/);
  stats.requests += 1;
  if (mm) { stats.mutates += 1; checkMutate(mm[1], body || {}, out); }
  else if (/googleAds:search(Stream)?$/.test(u)) {
    stats.queries += 1;
    const allowed = new Set(['query', 'pageSize', 'pageToken', 'validateOnly', 'returnTotalResultsCount', 'summaryRowSetting']);
    for (const k of Object.keys(body || {})) if (!allowed.has(k)) out.push(`request.${k}: Google's SearchGoogleAdsRequest has no field "${k}".`);
    checkGaql(body && body.query, out);
  }
  return out;
};

module.exports = { checkRequest, checkGaql, checkMutate, walk, stats, version: schema.version };
