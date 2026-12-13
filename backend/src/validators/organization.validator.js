const Joi = require('joi');
const { isValidZone } = require('../utils/timezone.util');
// an IANA time zone name such as Asia/Kolkata; the zone database of the server decides what is real
const timezone = () => Joi.string().max(64).custom((v, helpers) => (isValidZone(v) ? v : helpers.error('any.invalid'))).messages({ 'any.invalid': 'Choose a real time zone, like Asia/Kolkata.' });
const { websitePattern, websiteMessage } = require('./shared.validator');

// These lists are the backend's source of truth for allowed values.
// The frontend's dropdown options (src/constants/businessOptions.js) must
// stay in sync with these — if one changes, update the other.
const INDUSTRIES = [
  'E-commerce & Retail',
  'Fashion & Apparel',
  'Food & Beverage',
  'Health & Wellness',
  'Beauty & Cosmetics',
  'SaaS & Technology',
  'Education',
  'Real Estate',
  'Finance & Fintech',
  'Professional Services',
  'Travel & Hospitality',
  'Media & Entertainment',
  'Nonprofit',
  'Other',
];

const BUSINESS_TYPES = ['B2B', 'B2C', 'B2B2C', 'D2C', 'Marketplace', 'Agency', 'Nonprofit', 'Other'];

const BUSINESS_STAGES = [
  'Idea / pre-launch',
  'Early stage / startup',
  'Growing',
  'Established',
  'Enterprise',
];

const CURRENCIES = [
  'AED', 'AFN', 'ALL', 'AMD', 'ANG', 'AOA', 'ARS', 'AUD', 'AWG', 'AZN',
  'BAM', 'BBD', 'BDT', 'BGN', 'BHD', 'BIF', 'BMD', 'BND', 'BOB', 'BRL',
  'BSD', 'BTN', 'BWP', 'BYN', 'BZD', 'CAD', 'CDF', 'CHF', 'CLP', 'CNY',
  'COP', 'CRC', 'CUP', 'CVE', 'CZK', 'DJF', 'DKK', 'DOP', 'DZD', 'EGP',
  'ERN', 'ETB', 'EUR', 'FJD', 'FKP', 'GBP', 'GEL', 'GHS', 'GIP', 'GMD',
  'GNF', 'GTQ', 'GYD', 'HKD', 'HNL', 'HTG', 'HUF', 'IDR', 'ILS', 'INR',
  'IQD', 'IRR', 'ISK', 'JMD', 'JOD', 'JPY', 'KES', 'KGS', 'KHR', 'KMF',
  'KPW', 'KRW', 'KWD', 'KYD', 'KZT', 'LAK', 'LBP', 'LKR', 'LRD', 'LSL',
  'LYD', 'MAD', 'MDL', 'MGA', 'MKD', 'MMK', 'MNT', 'MOP', 'MRU', 'MUR',
  'MVR', 'MWK', 'MXN', 'MYR', 'MZN', 'NAD', 'NGN', 'NIO', 'NOK', 'NPR',
  'NZD', 'OMR', 'PAB', 'PEN', 'PGK', 'PHP', 'PKR', 'PLN', 'PYG', 'QAR',
  'RON', 'RSD', 'RUB', 'RWF', 'SAR', 'SBD', 'SCR', 'SDG', 'SEK', 'SGD',
  'SHP', 'SLE', 'SOS', 'SRD', 'SSP', 'STN', 'SYP', 'SZL', 'THB', 'TJS',
  'TMT', 'TND', 'TOP', 'TRY', 'TTD', 'TWD', 'TZS', 'UAH', 'UGX', 'USD',
  'UYU', 'UZS', 'VES', 'VND', 'VUV', 'WST', 'XAF', 'XCD', 'XOF', 'XPF',
  'YER', 'ZAR', 'ZMW', 'ZWL', 'Other',
];

const COUNTRIES = [
  'Afghanistan', 'Albania', 'Algeria', 'Andorra', 'Angola', 'Antigua and Barbuda',
  'Argentina', 'Armenia', 'Australia', 'Austria', 'Azerbaijan', 'Bahamas', 'Bahrain',
  'Bangladesh', 'Barbados', 'Belarus', 'Belgium', 'Belize', 'Benin', 'Bhutan',
  'Bolivia', 'Bosnia and Herzegovina', 'Botswana', 'Brazil', 'Brunei', 'Bulgaria',
  'Burkina Faso', 'Burundi', 'Cabo Verde', 'Cambodia', 'Cameroon', 'Canada',
  'Central African Republic', 'Chad', 'Chile', 'China', 'Colombia', 'Comoros',
  'Congo (Republic of the)', 'Congo (Democratic Republic of the)', 'Costa Rica',
  'Croatia', 'Cuba', 'Cyprus', 'Czech Republic', 'Denmark', 'Djibouti', 'Dominica',
  'Dominican Republic', 'Ecuador', 'Egypt', 'El Salvador', 'Equatorial Guinea',
  'Eritrea', 'Estonia', 'Eswatini', 'Ethiopia', 'Fiji', 'Finland', 'France',
  'Gabon', 'Gambia', 'Georgia', 'Germany', 'Ghana', 'Greece', 'Grenada',
  'Guatemala', 'Guinea', 'Guinea-Bissau', 'Guyana', 'Haiti', 'Honduras', 'Hungary',
  'Iceland', 'India', 'Indonesia', 'Iran', 'Iraq', 'Ireland', 'Israel', 'Italy',
  'Jamaica', 'Japan', 'Jordan', 'Kazakhstan', 'Kenya', 'Kiribati', 'Kosovo',
  'Kuwait', 'Kyrgyzstan', 'Laos', 'Latvia', 'Lebanon', 'Lesotho', 'Liberia',
  'Libya', 'Liechtenstein', 'Lithuania', 'Luxembourg', 'Madagascar', 'Malawi',
  'Malaysia', 'Maldives', 'Mali', 'Malta', 'Marshall Islands', 'Mauritania',
  'Mauritius', 'Mexico', 'Micronesia', 'Moldova', 'Monaco', 'Mongolia',
  'Montenegro', 'Morocco', 'Mozambique', 'Myanmar', 'Namibia', 'Nauru', 'Nepal',
  'Netherlands', 'New Zealand', 'Nicaragua', 'Niger', 'Nigeria', 'North Korea',
  'North Macedonia', 'Norway', 'Oman', 'Pakistan', 'Palau', 'Palestine', 'Panama',
  'Papua New Guinea', 'Paraguay', 'Peru', 'Philippines', 'Poland', 'Portugal',
  'Qatar', 'Romania', 'Russia', 'Rwanda', 'Saint Kitts and Nevis', 'Saint Lucia',
  'Saint Vincent and the Grenadines', 'Samoa', 'San Marino', 'Sao Tome and Principe',
  'Saudi Arabia', 'Senegal', 'Serbia', 'Seychelles', 'Sierra Leone', 'Singapore',
  'Slovakia', 'Slovenia', 'Solomon Islands', 'Somalia', 'South Africa', 'South Korea',
  'South Sudan', 'Spain', 'Sri Lanka', 'Sudan', 'Suriname', 'Sweden', 'Switzerland',
  'Syria', 'Taiwan', 'Tajikistan', 'Tanzania', 'Thailand', 'Timor-Leste', 'Togo',
  'Tonga', 'Trinidad and Tobago', 'Tunisia', 'Turkey', 'Turkmenistan', 'Tuvalu',
  'Uganda', 'Ukraine', 'United Arab Emirates', 'United Kingdom', 'United States',
  'Uruguay', 'Uzbekistan', 'Vanuatu', 'Vatican City', 'Venezuela', 'Vietnam',
  'Yemen', 'Zambia', 'Zimbabwe', 'Other',
];

// Accepts a bare domain ("novabackpacks.com") or a full URL with protocol —
// normalizeWebsite.util.js adds the protocol back before saving.

const createOrganizationSchema = Joi.object({
  name: Joi.string().min(2).max(150).required(),
  website: Joi.string().pattern(websitePattern).allow('', null).messages({
    'string.pattern.base': websiteMessage,
  }),
  industry: Joi.string().valid(...INDUSTRIES).required(),
  country: Joi.string().valid(...COUNTRIES).required(),
  currency: Joi.string().valid(...CURRENCIES).required(),
  businessType: Joi.string().valid(...BUSINESS_TYPES).required(),
  description: Joi.string().min(10).max(2000).required(),
  targetMarket: Joi.string().max(1000).allow('', null),
  businessStage: Joi.string().valid(...BUSINESS_STAGES).required(),
  timezone: timezone().allow(null),
});

const updateOrganizationSchema = Joi.object({
  name: Joi.string().min(2).max(150),
  website: Joi.string().pattern(websitePattern).allow('', null).messages({
    'string.pattern.base': websiteMessage,
  }),
  industry: Joi.string().valid(...INDUSTRIES),
  country: Joi.string().valid(...COUNTRIES),
  currency: Joi.string().valid(...CURRENCIES),
  businessType: Joi.string().valid(...BUSINESS_TYPES),
  description: Joi.string().min(10).max(2000),
  targetMarket: Joi.string().max(1000).allow('', null),
  businessStage: Joi.string().valid(...BUSINESS_STAGES),
  timezone: timezone().allow(null, ''),
}).min(1);

module.exports = {
  createOrganizationSchema,
  updateOrganizationSchema,
  INDUSTRIES,
  BUSINESS_TYPES,
  BUSINESS_STAGES,
  CURRENCIES,
  COUNTRIES,
};
