// Which time zone a business's clock times mean ("post at 9:00 AM"). The business's own setting wins; failing that, the time zone of its connected ad account (a real, chosen
// setting of its own); failing that, a country that has exactly one. Otherwise there is no honest answer, and scheduling asks for one instead of guessing from the server.
const { Organization, MetaAdAccount, GoogleAdAccount } = require('../models');
const { isValidZone } = require('../utils/timezone.util');

// countries that have a single time zone, so the country alone decides (the ones with several are left out on purpose: a guess would be wrong for part of them)
const SINGLE_ZONE = {
  India: 'Asia/Kolkata', 'Sri Lanka': 'Asia/Colombo', Bangladesh: 'Asia/Dhaka', Pakistan: 'Asia/Karachi', Nepal: 'Asia/Kathmandu', Singapore: 'Asia/Singapore', Japan: 'Asia/Tokyo',
  'South Korea': 'Asia/Seoul', Thailand: 'Asia/Bangkok', Vietnam: 'Asia/Ho_Chi_Minh', Philippines: 'Asia/Manila', 'United Arab Emirates': 'Asia/Dubai', 'Saudi Arabia': 'Asia/Riyadh',
  Qatar: 'Asia/Qatar', Kuwait: 'Asia/Kuwait', Israel: 'Asia/Jerusalem', Turkey: 'Europe/Istanbul', Egypt: 'Africa/Cairo', Nigeria: 'Africa/Lagos', Kenya: 'Africa/Nairobi',
  'South Africa': 'Africa/Johannesburg', Ghana: 'Africa/Accra', 'United Kingdom': 'Europe/London', Ireland: 'Europe/Dublin', France: 'Europe/Paris', Germany: 'Europe/Berlin',
  Italy: 'Europe/Rome', Spain: 'Europe/Madrid', Netherlands: 'Europe/Amsterdam', Belgium: 'Europe/Brussels', Switzerland: 'Europe/Zurich', Austria: 'Europe/Vienna', Poland: 'Europe/Warsaw',
  Sweden: 'Europe/Stockholm', Norway: 'Europe/Oslo', Denmark: 'Europe/Copenhagen', Finland: 'Europe/Helsinki', Greece: 'Europe/Athens', Portugal: 'Europe/Lisbon', 'Czech Republic': 'Europe/Prague',
  Hungary: 'Europe/Budapest', Romania: 'Europe/Bucharest', Ukraine: 'Europe/Kyiv', 'New Zealand': 'Pacific/Auckland', Colombia: 'America/Bogota', Peru: 'America/Lima', Argentina: 'America/Argentina/Buenos_Aires',
  Chile: 'America/Santiago', Malaysia: 'Asia/Kuala_Lumpur', 'Hong Kong': 'Asia/Hong_Kong', Taiwan: 'Asia/Taipei', China: 'Asia/Shanghai',
};

const zoneForCountry = (country) => SINGLE_ZONE[country] || null;

// -> { zone, source: 'business' | 'meta_ad_account' | 'google_ad_account' | 'country' } or null
const resolve = async (organizationId) => {
  const org = await Organization.findByPk(organizationId, { attributes: ['id', 'country', 'timezone'] });
  if (!org) return null;
  if (isValidZone(org.timezone)) return { zone: org.timezone, source: 'business' };
  const meta = await MetaAdAccount.unscoped().findOne({ where: { organizationId, status: 'connected' }, attributes: ['timezoneName'], order: [['id', 'ASC']] });
  if (meta && isValidZone(meta.timezoneName)) return { zone: meta.timezoneName, source: 'meta_ad_account' };
  const google = await GoogleAdAccount.unscoped().findOne({ where: { organizationId, status: 'connected' }, attributes: ['timeZone'], order: [['id', 'ASC']] });
  if (google && isValidZone(google.timeZone)) return { zone: google.timeZone, source: 'google_ad_account' };
  const byCountry = zoneForCountry(org.country);
  return byCountry ? { zone: byCountry, source: 'country' } : null;
};

module.exports = { resolve, zoneForCountry, SINGLE_ZONE };
