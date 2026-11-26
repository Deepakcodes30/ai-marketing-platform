#!/usr/bin/env node
// Builds tests/fixtures/google-ads-schema.json: a compact copy of Google's OWN published Google Ads API definitions (the .proto files in github.com/googleapis/googleapis,
// google/ads/googleads/<version>), so the tests can check that every request this platform builds uses only fields, enum values and shapes Google defines.
//
//   git clone --depth 1 --filter=blob:none --sparse https://github.com/googleapis/googleapis.git g && cd g && git sparse-checkout set google/ads/googleads/v25 google/api google/rpc
//   node scripts/build-google-schema.js /path/to/g v25
//
// Re-run it against the new version folder when GOOGLE_ADS_API_VERSION moves (v26...): the tests then show exactly what Google removed or renamed.
const fs = require('fs');
const path = require('path');
const protobuf = require('protobufjs');

const root = process.argv[2];
const version = process.argv[3] || 'v25';
if (!root || !fs.existsSync(path.join(root, 'google/ads/googleads', version))) { console.error('Usage: node scripts/build-google-schema.js <googleapis checkout> [v25]'); process.exit(2); }

const files = [];
const walk = (dir) => { for (const e of fs.readdirSync(dir, { withFileTypes: true })) { const p = path.join(dir, e.name); if (e.isDirectory()) walk(p); else if (p.endsWith('.proto')) files.push(p); } };
['resources', 'common', 'enums', 'services'].forEach((d) => walk(path.join(root, 'google/ads/googleads', version, d)));

const pb = new protobuf.Root();
pb.resolvePath = (origin, target) => {
  const here = path.join(root, target);
  if (fs.existsSync(here)) return here;
  const bundled = path.join(path.dirname(require.resolve('protobufjs/package.json')), target);
  return fs.existsSync(bundled) ? bundled : target;
};

const pkg = `google.ads.googleads.${version}`;
const behavior = (f) => {
  const raw = f.options && (f.options['(google.api.field_behavior)'] ?? f.options['(.google.api.field_behavior)']);
  const list = raw === undefined ? [] : [].concat(raw).map(String);
  return { o: list.includes('OUTPUT_ONLY'), i: list.includes('IMMUTABLE'), q: list.includes('REQUIRED') };
};

(async () => {
  pb.keepCase = true;
  await pb.load(files, { keepCase: true });
  pb.resolveAll();
  const messages = {}; const enums = {};
  const take = (obj) => {
    for (const n of obj.nestedArray || []) {
      if (n instanceof protobuf.Enum) { enums[n.fullName.slice(1)] = Object.keys(n.values); continue; }
      if (n instanceof protobuf.Type) {
        if (n.options && n.options.map_entry) continue;
        const f = {};
        for (const fld of n.fieldsArray) {
          const e = { };
          if (fld.resolvedType instanceof protobuf.Enum) { e.k = 'e'; e.t = fld.resolvedType.fullName.slice(1); }
          else if (fld.resolvedType instanceof protobuf.Type) { e.k = 'm'; e.t = fld.resolvedType.fullName.slice(1); }
          else { e.k = 's'; e.t = fld.type; }
          if (fld.repeated) e.r = 1;
          if (fld.map) e.map = 1;
          const b = behavior(fld);
          if (b.o) e.o = 1; if (b.i) e.i = 1; if (b.q) e.q = 1;
          if (fld.partOf) e.one = fld.partOf.name;
          const ref = fld.options && (fld.options['(google.api.resource_reference).type'] || fld.options['(google.api.resource_reference).child_type']);
          if (ref && String(ref).startsWith('googleads.googleapis.com/')) e.ref = String(ref).split('/')[1];
          f[fld.name] = e;
        }
        messages[n.fullName.slice(1)] = f;
      }
      if (n.nestedArray) take(n);
    }
  };
  take(pb.lookup(pkg));
  // well-known types the Ads API uses, so the walker never meets an unknown type
  const keep = {};
  for (const [name, f] of Object.entries(messages)) {
    const inScope = name.startsWith(`${pkg}.resources.`) || name.startsWith(`${pkg}.common.`) || /Operation$/.test(name) || /\.(MutateOperation|MutateGoogleAdsRequest|SearchGoogleAdsRequest)$/.test(name);
    if (inScope) keep[name] = f;
  }
  // closure: every message and enum a kept message points to
  const stack = Object.keys(keep);
  while (stack.length) { const m = keep[stack.pop()]; for (const e of Object.values(m)) if (e.k === 'm' && messages[e.t] && !keep[e.t]) { keep[e.t] = messages[e.t]; stack.push(e.t); } }
  const enumsKept = {};
  for (const m of Object.values(keep)) for (const e of Object.values(m)) if (e.k === 'e') enumsKept[e.t] = enums[e.t];
  const out = { version, package: pkg, messages: keep, enums: enumsKept };
  const dest = path.join(__dirname, '../tests/fixtures/google-ads-schema.json');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, JSON.stringify(out));
  console.log(`${path.relative(process.cwd(), dest)}: ${Object.keys(keep).length} messages, ${Object.keys(enumsKept).length} enums, ${(fs.statSync(dest).size / 1024).toFixed(0)} KB`);
})().catch((e) => { console.error(e.message); process.exit(1); });
