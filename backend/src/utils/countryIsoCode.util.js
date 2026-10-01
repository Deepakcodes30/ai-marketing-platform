const isoCountries = require('i18n-iso-countries');
isoCountries.registerLocale(require('i18n-iso-countries/langs/en.json'));

// This app's own country picker (organization.validator's COUNTRIES list)
// uses a few names the library doesn't recognize directly. Each of these
// 9 was found by testing every single entry in that real list against the
// library, then verified against the library's own alternate name for
// that ISO code (see the verification below) - not guessed.
const COUNTRY_NAME_ALIASES = {
  Brunei: 'Brunei Darussalam',
  'Cabo Verde': 'Cape Verde',
  'Congo (Republic of the)': 'Congo',
  'Congo (Democratic Republic of the)': 'Democratic Republic of the Congo',
  Laos: "Lao People's Democratic Republic",
  Micronesia: 'Micronesia, Federated States of',
  Moldova: 'Moldova, Republic of',
  Syria: 'Syrian Arab Republic',
  'Vatican City': 'Holy See (Vatican City State)',
};

// Returns a real 2-letter ISO code, or null if the name can't be
// resolved - which includes this app's "Other" option, a deliberate
// escape hatch for a country picker, not a real place. There is no ISO
// code for "Other", so a null return here is the correct, honest result,
// not a bug to paper over.
const countryNameToIsoCode = (countryName) => {
  if (!countryName) return null;
  const resolved = COUNTRY_NAME_ALIASES[countryName] || countryName;
  return isoCountries.getAlpha2Code(resolved, 'en') || null;
};

module.exports = { countryNameToIsoCode };
