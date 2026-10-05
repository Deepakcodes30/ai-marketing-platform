// Google location targeting.
//
// The old version targeted ONE thing: the organization's country, resolved by taking the first
// suggestion for the country's name - without checking the result was actually a country - and with
// no say over how people are matched to it. Google supports countries, states/regions, cities,
// postal areas, a radius around an address, exclusions, and a choice of how people are matched to
// the places; a small business ("we serve Mumbai and Pune, not the rest of India") needs most of it.
//
// Everything a person picks is re-verified against Google by ID - names and types come from Google,
// never from the client - and its target TYPE must fit what they said they were choosing (a "Country"
// result can't slip into a Cities choice and quietly target a whole country).

const AppError = require('../errors/AppError');

const MODES = {
  WORLDWIDE: { label: 'Worldwide', description: 'Every country and territory Google supports' },
  COUNTRIES: { label: 'Countries', description: 'Whole countries' },
  STATES: { label: 'States / regions', description: 'States, provinces and regions' },
  CITIES: { label: 'Cities & postal areas', description: 'Cities, towns, districts and postal codes' },
  RADIUS: { label: 'Radius around a place', description: 'Everyone within a distance of an address' },
};

// How people are matched to the places. Only two positive options exist for Search and Performance Max:
// SEARCH_INTEREST can no longer be set on Search, and exclusions are always presence-only (Google no longer allows
// PRESENCE_OR_INTEREST for negative matching on Search or Performance Max), so there is no negative choice to offer.
const PRESENCE = {
  PRESENCE_OR_INTEREST: {
    label: 'People in, regularly in, or interested in these places',
    description: "Google's default and recommendation. Also reaches people who aren't there but have shown interest in the place.",
  },
  PRESENCE: {
    label: 'Only people in, or regularly in, these places',
    description: "Narrower. Choose this if you only serve people who are physically there (a salon, a plumber). Google notes switching away from the default usually lowers impressions.",
  },
};

const LIMITS = {
  MAX_TARGETS: 50,
  MAX_EXCLUSIONS: 50,
  MAX_PROXIMITIES: 20,
  // Google's help states the one official minimum: "a radius of at least 1 km". Its API reference does not state an upper limit
  // (third-party sources say 500 and disagree on the unit), and a rejected radius would fail an approval after the campaign exists -
  // so the cap is one that is valid under every reading: 500 km, 300 miles. Larger areas are better expressed as states or countries.
  RADIUS_MIN_KM: 1,
  RADIUS_MAX_KM: 500,
  RADIUS_MAX_MILES: 300,
  SEARCH_RESULTS: 15,
  VERIFY_CHUNK: 25, // Google's suggest call takes at most 25 names; resource-name lookups are chunked the same way, to be safe
};
const KM_PER_MILE = 1.609344;

// Google's target types, grouped by what a person means when they pick a mode. Unknown types (Google has many: "DMA Region",
// "Union Territory", "Okrug"...) are never silently dropped - they are accepted in the non-country modes and labeled with their
// type in the UI. A COUNTRY is only ever accepted in Countries mode.
const TYPE_GROUPS = {
  COUNTRY: ['Country'],
  STATE: ['State', 'Province', 'Region', 'Territory', 'Union Territory', 'Department', 'Governorate', 'Prefecture', 'Autonomous Community', 'Canton', 'Okrug'],
  CITY: ['City', 'Municipality', 'Borough', 'Commune', 'City Region', 'Neighborhood', 'District', 'County', 'Postal Code'],
};
const classifyType = (targetType) => {
  for (const [group, types] of Object.entries(TYPE_GROUPS)) if (types.includes(targetType)) return group;
  return 'OTHER';
};
const acceptedGroups = (mode) => (mode === 'COUNTRIES' ? ['COUNTRY'] : mode === 'STATES' ? ['STATE', 'OTHER'] : mode === 'CITIES' ? ['CITY', 'OTHER'] : []);

const digits = (v) => String(v ?? '').replace(/\D/g, '');
const clean = (v, max = 100) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, max);

const normalizeSuggestion = (s) => {
  const g = s?.geoTargetConstant;
  if (!g?.resourceName) return null;
  return {
    id: String(g.id || digits(g.resourceName)),
    resourceName: g.resourceName,
    name: g.name || null,
    canonicalName: g.canonicalName || g.name || null,
    targetType: g.targetType || null,
    countryCode: g.countryCode || null,
    status: g.status || null,
    reach: s.reach != null ? Number(s.reach) : null,
  };
};

// ------------------------------------------------------------------ searching

// `post(body)` POSTs to Google's geoTargetConstants:suggest and resolves to the response body.
// kind: COUNTRY | STATE | CITY | ANY - which group of places the person is looking for.
// Restricted to a country when one is given (essential for cities: there are many Springfields, and more than one Mumbai-like name).
const searchLocations = async ({ post, query, kind = 'ANY', countryCode }) => {
  const q = clean(query, 100);
  if (q.length < 2) throw new AppError('Type at least 2 characters to search for a place.', 400, 'VALIDATION_ERROR');
  if (countryCode != null && !/^[A-Za-z]{2}$/.test(String(countryCode))) throw new AppError('The country must be a two-letter code, e.g. IN.', 400, 'VALIDATION_ERROR');
  const body = { locale: 'en', locationNames: { names: [q] } };
  if (countryCode) body.countryCode = String(countryCode).toUpperCase();
  const response = await post(body);
  const wanted = kind === 'COUNTRY' ? ['COUNTRY'] : kind === 'STATE' ? ['STATE', 'OTHER'] : kind === 'CITY' ? ['CITY', 'OTHER'] : null;
  const rank = (r) => (wanted ? (wanted.indexOf(classifyType(r.targetType)) === 0 ? 0 : 1) : 0);
  return (response.geoTargetConstantSuggestions || [])
    .map(normalizeSuggestion)
    .filter((r) => r && r.status === 'ENABLED' && (!wanted || wanted.includes(classifyType(r.targetType))))
    .sort((a, b) => rank(a) - rank(b) || (b.reach || 0) - (a.reach || 0))
    .slice(0, LIMITS.SEARCH_RESULTS);
};

// Looks up chosen places by resource name. Returns a map resourceName -> normalized place; a place Google doesn't return is simply absent.
const verifyGeoTargets = async ({ post, resourceNames }) => {
  const found = {};
  const unique = [...new Set(resourceNames)];
  for (let i = 0; i < unique.length; i += LIMITS.VERIFY_CHUNK) {
    const response = await post({ locale: 'en', geoTargets: { geoTargetConstants: unique.slice(i, i + LIMITS.VERIFY_CHUNK) } });
    for (const s of response.geoTargetConstantSuggestions || []) {
      const n = normalizeSuggestion(s);
      if (n) found[n.resourceName] = n;
    }
  }
  return found;
};

// ----------------------------------------------------------------- validating

const toResourceName = (item) => {
  const id = digits(item?.id ?? item?.resourceName);
  return id ? `geoTargetConstants/${id}` : null;
};

const normalizeProximity = (p, index) => {
  const label = `Radius #${index + 1}`;
  const a = p?.address || {};
  const address = {
    streetAddress: clean(a.streetAddress) || undefined,
    cityName: clean(a.cityName) || undefined,
    provinceCode: clean(a.provinceCode, 10) || undefined,
    postalCode: clean(a.postalCode, 20) || undefined,
    countryCode: String(a.countryCode || '').trim().toUpperCase(),
  };
  if (!/^[A-Z]{2}$/.test(address.countryCode)) throw new AppError(`${label}: choose the country (a two-letter code like IN).`, 400, 'VALIDATION_ERROR');
  if (!address.streetAddress && !address.cityName && !address.postalCode) {
    throw new AppError(`${label}: give at least a city, a postal code or a street address for the centre of the radius.`, 400, 'VALIDATION_ERROR');
  }
  const units = p?.radiusUnits === 'MILES' ? 'MILES' : p?.radiusUnits === 'KILOMETERS' ? 'KILOMETERS' : null;
  if (!units) throw new AppError(`${label}: choose kilometres or miles.`, 400, 'VALIDATION_ERROR');
  const radius = Number(p?.radius);
  if (!Number.isFinite(radius)) throw new AppError(`${label}: the radius must be a number.`, 400, 'VALIDATION_ERROR');
  const km = units === 'MILES' ? radius * KM_PER_MILE : radius;
  if (km < LIMITS.RADIUS_MIN_KM) throw new AppError(`${label}: Google needs a radius of at least 1 km around a place.`, 400, 'VALIDATION_ERROR');
  const max = units === 'MILES' ? LIMITS.RADIUS_MAX_MILES : LIMITS.RADIUS_MAX_KM;
  if (radius > max) {
    throw new AppError(`${label}: the largest radius supported here is ${LIMITS.RADIUS_MAX_KM} km (${LIMITS.RADIUS_MAX_MILES} miles). For a wider area, target states or countries instead.`, 400, 'VALIDATION_ERROR');
  }
  const text = [address.streetAddress, address.cityName, address.postalCode, address.countryCode].filter(Boolean).join(', ');
  return { label: `${radius} ${units === 'MILES' ? 'mi' : 'km'} around ${text}`, address, radius, radiusUnits: units };
};

// Turns what a person picked into a record that can be trusted: every place is re-fetched from Google by ID (so names, types and
// status are Google's, not the client's), must be ENABLED, must fit the chosen mode, and can't be both targeted and excluded.
// `post` is the geoTargetConstants:suggest caller; it is not used at all when there is nothing to look up (e.g. plain Worldwide).
const validateLocationTargeting = async ({ input, post }) => {
  const mode = input?.mode;
  if (!MODES[mode]) throw new AppError(`Choose where you sell: ${Object.values(MODES).map((m) => m.label).join(', ')}.`, 400, 'VALIDATION_ERROR');
  const presence = input?.presence;
  if (!PRESENCE[presence]) throw new AppError('Choose how people should be matched to these places.', 400, 'VALIDATION_ERROR');

  const targetsIn = Array.isArray(input.targets) ? input.targets : [];
  const exclusionsIn = Array.isArray(input.exclusions) ? input.exclusions : [];
  const proxIn = Array.isArray(input.proximities) ? input.proximities : [];
  const tNames = [...new Set(targetsIn.map(toResourceName))];
  const eNames = [...new Set(exclusionsIn.map(toResourceName))];
  if (tNames.includes(null) || eNames.includes(null)) throw new AppError('One of the chosen places is not valid. Pick it again from the search results.', 400, 'VALIDATION_ERROR');
  if (tNames.length > LIMITS.MAX_TARGETS) throw new AppError(`Choose at most ${LIMITS.MAX_TARGETS} places to target.`, 400, 'VALIDATION_ERROR');
  if (eNames.length > LIMITS.MAX_EXCLUSIONS) throw new AppError(`Exclude at most ${LIMITS.MAX_EXCLUSIONS} places.`, 400, 'VALIDATION_ERROR');
  if (proxIn.length > LIMITS.MAX_PROXIMITIES) throw new AppError(`Use at most ${LIMITS.MAX_PROXIMITIES} radius areas.`, 400, 'VALIDATION_ERROR');

  const warnings = [];
  let proximities = [];
  if (mode === 'WORLDWIDE') {
    if (tNames.length || proxIn.length) throw new AppError('Worldwide has no specific places to target - choose Countries, States, Cities or Radius instead, or remove the places.', 400, 'VALIDATION_ERROR');
    if (input.acknowledgeWorldwide !== true) throw new AppError('Worldwide shows your ads in every country. Confirm that is what you want, or choose specific places.', 400, 'VALIDATION_ERROR');
    warnings.push('Worldwide shows your ads in every country and territory Google supports (except any you exclude), and your budget is spent across all of them. Most small businesses sell somewhere specific.');
  } else if (mode === 'RADIUS') {
    if (tNames.length) throw new AppError('A radius campaign targets distances around addresses - remove the individually chosen places, or switch the mode.', 400, 'VALIDATION_ERROR');
    if (proxIn.length === 0) throw new AppError('Add at least one place and a radius around it.', 400, 'VALIDATION_ERROR');
    proximities = proxIn.map(normalizeProximity);
    warnings.push('Google notes that a very small radius may show your ads only intermittently, or not at all.');
  } else {
    if (proxIn.length) throw new AppError('A radius can only be used in Radius mode - remove it, or switch the mode.', 400, 'VALIDATION_ERROR');
    if (tNames.length === 0) throw new AppError(`Choose at least one ${mode === 'COUNTRIES' ? 'country' : mode === 'STATES' ? 'state or region' : 'city or postal area'}.`, 400, 'VALIDATION_ERROR');
  }

  const overlap = tNames.filter((n) => eNames.includes(n));
  if (overlap.length) throw new AppError('A place can be targeted or excluded, not both. Remove it from one list.', 400, 'VALIDATION_ERROR');

  // Everything with an ID is re-fetched from Google - the client's names and types are never trusted.
  const lookup = [...tNames, ...eNames];
  let known = {};
  if (lookup.length) known = await verifyGeoTargets({ post, resourceNames: lookup });
  const resolve = (names) =>
    names.map((rn) => {
      const place = known[rn];
      if (!place) throw new AppError(`A place you chose (${rn.split('/').pop()}) wasn't found at Google any more. Search for it again.`, 400, 'VALIDATION_ERROR');
      if (place.status !== 'ENABLED') throw new AppError(`"${place.canonicalName || place.name}" can no longer be targeted (Google lists it as ${String(place.status).toLowerCase().replace(/_/g, ' ')}). Choose another.`, 400, 'VALIDATION_ERROR');
      return { ...place };
    });
  const targets = resolve(tNames);
  const exclusions = resolve(eNames);

  const ok = acceptedGroups(mode);
  for (const t of targets) {
    if (!ok.includes(classifyType(t.targetType))) {
      const meant = mode === 'COUNTRIES' ? 'a country' : mode === 'STATES' ? 'a state or region' : 'a city or postal area';
      throw new AppError(
        `"${t.canonicalName}" is a ${String(t.targetType).toLowerCase()}, not ${meant}. You chose "${MODES[mode].label}" - pick a matching place, or switch the mode.`,
        400,
        'VALIDATION_ERROR'
      );
    }
  }
  if (targets.length > 1 && new Set(targets.map((t) => t.countryCode)).size > 1 && mode !== 'COUNTRIES') warnings.push('These places are in more than one country.');

  return {
    mode,
    countryCode: input.countryCode ? String(input.countryCode).toUpperCase() : null,
    targets: targets.map(({ status, ...rest }) => rest),
    proximities,
    exclusions: exclusions.map(({ status, ...rest }) => rest),
    presence,
    warnings,
  };
};

// ------------------------------------------------------------- what Google gets

// Every location criterion for ONE campaign, as `create` bodies. They go to Google in a single mutate, which is atomic - a campaign
// can't end up with half its places. An exclusion is a location criterion with negative:true. Radius areas are addresses that Google
// geocodes itself (Google: "by setting an address and radius. The geo point will be automatically computed").
const buildLocationCriteria = ({ campaignResourceName, locationTargeting }) => {
  const lt = locationTargeting;
  return [
    ...(lt.targets || []).map((t) => ({ campaign: campaignResourceName, location: { geoTargetConstant: t.resourceName } })),
    ...(lt.proximities || []).map((p) => ({
      campaign: campaignResourceName,
      proximity: { address: Object.fromEntries(Object.entries(p.address).filter(([, v]) => v)), radius: p.radius, radiusUnits: p.radiusUnits },
    })),
    ...(lt.exclusions || []).map((e) => ({ campaign: campaignResourceName, negative: true, location: { geoTargetConstant: e.resourceName } })),
  ];
};

// The campaign-level matching setting, always sent explicitly so the draft shows what will actually run. Only the positive side is set:
// the negative side can only be PRESENCE for Search and Performance Max, which is also its default.
const geoTargetTypeSetting = (lt) => ({ positiveGeoTargetType: lt.presence });

const positiveGeoResourceNames = (lt) => (lt?.targets || []).map((t) => t.resourceName);

module.exports = {
  MODES,
  PRESENCE,
  LIMITS,
  TYPE_GROUPS,
  classifyType,
  acceptedGroups,
  searchLocations,
  verifyGeoTargets,
  validateLocationTargeting,
  normalizeProximity,
  buildLocationCriteria,
  geoTargetTypeSetting,
  positiveGeoResourceNames,
};
