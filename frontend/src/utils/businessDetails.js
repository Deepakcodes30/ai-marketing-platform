// Editing the details a business was created with (Settings > Workspace). Pure helpers: nothing here talks to the network.
// The server only lets an owner or an admin change these, and it checks each value; these helpers only decide what to show and what to send.

export const DETAIL_FIELDS = ['name', 'website', 'industry', 'businessType', 'country', 'currency', 'businessStage', 'description', 'targetMarket', 'timezone'];

export const canEditDetails = (role) => ['owner', 'admin'].includes(String(role || '').toLowerCase());

export const formFrom = (org) => Object.fromEntries(DETAIL_FIELDS.map((k) => [k, org && org[k] != null ? String(org[k]) : '']));

// Only what the person changed is sent, so a value saved earlier that today's rules would refuse is never re-checked unless they touch it.
export const changesOf = (form, org) => {
  const before = formFrom(org); const out = {};
  for (const k of DETAIL_FIELDS) { const now = String(form[k] == null ? '' : form[k]).trim(); if (now !== before[k].trim()) out[k] = now; }
  return out;
};

// Plain-language problems for the changed fields, matching the server's own rules (a name of 2+ characters, a description of 10+).
export const problemsOf = (changes) => {
  const p = {};
  if ('name' in changes && (changes.name.length < 2 || changes.name.length > 150)) p.name = 'Use 2 to 150 characters.';
  if ('description' in changes && (changes.description.length < 10 || changes.description.length > 2000)) p.description = 'Use 10 to 2000 characters.';
  if ('targetMarket' in changes && changes.targetMarket.length > 1000) p.targetMarket = 'Use up to 1000 characters.';
  for (const k of ['industry', 'businessType', 'country', 'currency', 'businessStage']) if (k in changes && !changes[k]) p[k] = 'Choose one.';
  if ('timezone' in changes && changes.timezone && !/^[A-Za-z_]+(\/[A-Za-z0-9_+-]+)*$/.test(changes.timezone)) p.timezone = 'Choose a time zone from the list.';
  return p;
};

// A saved value that is no longer in the list of choices is still shown (so the box is not blank), but is not offered to anyone else.
export const withCurrent = (options, value) => (value && !(options || []).includes(value) ? [value, ...(options || [])] : options || []);

export const moneyChanged = (changes) => 'currency' in changes || 'country' in changes;
