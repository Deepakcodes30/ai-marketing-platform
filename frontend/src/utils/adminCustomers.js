// Users & Businesses and Transactions: wording and form checks. Pure helpers; the server validates everything again.
import { dateText, rupees } from './adminPricing';

export const CUSTOMER_TABS = [['people', 'People'], ['businesses', 'Businesses']];
// Names, emails and sign-in details are for the roles that need them; the server leaves them out for the others.
export const seesPeople = (permissions = []) => permissions.includes('customers.pii.view');
export const PEOPLE_HIDDEN = 'Names and email addresses are not shown to your role.';
export const peopleText = (people = []) => people.map((p) => `${p.count} ${(ROLE_WORDS[p.role] || p.role).toLowerCase()}${p.count === 1 ? '' : 's'}`).join(', ') || 'None';
export const ROLE_WORDS = { owner: 'Owner', admin: 'Admin', editor: 'Editor', viewer: 'Viewer' };
const some = (n, one, many) => `${Number(n).toLocaleString('en-IN')} ${n === 1 ? one : many}`;

// A date box -> the end of that day where the administrator is. Empty means no end.
export const freeAccessValues = ({ planId, until }, now = new Date()) => {
  if (!planId) return { problems: ['Choose a plan.'] };
  if (!until) return { values: { planId: Number(planId), until: null } };
  const end = new Date(`${until}T23:59:59`);
  if (Number.isNaN(end.getTime()) || end <= now) return { problems: ['Choose an end date from today on, or leave it empty.'] };
  return { values: { planId: Number(planId), until: end.toISOString() } };
};

export const standingText = (b) => [
  b.freeAccess ? `free access to ${b.freeAccess.plan || 'a plan'}${b.freeAccess.until ? ` until ${dateText(b.freeAccess.until)}` : ', no end date'}` : `${b.plan || 'no'} plan`,
  b.paidUntil ? `paid until ${dateText(b.paidUntil)}` : '',
].filter(Boolean).join(' · ');

// What a suspension of this business does, before it is confirmed.
export const suspensionLines = (b) => [
  'Nobody in it can open it, and automatic work for it stops: publishing, syncing, AI and automatic ad changes. Nothing is deleted.',
  ...(b.scheduledPosts ? [`${some(b.scheduledPosts, 'scheduled post waits', 'scheduled posts wait')}. Any whose time passes meanwhile become drafts when you restore it.`] : []),
  ...(b.liveCampaigns ? [`${some(b.liveCampaigns, 'ad campaign keeps', 'ad campaigns keep')} running and spending on Meta or Google. Ads belong to the customer’s own ad account and can only be paused there.`] : []),
  ...(b.paidUntil ? [`Its paid term keeps running until ${dateText(b.paidUntil)}. Nothing is refunded automatically.`] : []),
];

export const HISTORY_WORDS = {
  'customers.user_suspended': 'Suspended', 'customers.user_restored': 'Restored', 'customers.business_suspended': 'Suspended', 'customers.business_restored': 'Restored',
  'customers.free_access_given': 'Free access given', 'customers.free_access_ended': 'Free access ended',
};

export const PAYMENT_STATUS = { paid: 'Paid', refunded: 'Refunded', failed: 'Failed', created: 'Not completed' };
export const paymentText = (p) => (p.kind === 'plan' ? `${p.item} plan, ${p.months === 1 ? '1 month' : `${p.months} months`}` : `${Number(p.credits || 0).toLocaleString('en-IN')} credits`);
export const paymentDetails = (p) => [
  `${rupees(p.subtotalPaise)} before GST`, p.invoice ? `invoice ${p.invoice}` : '', p.refundedPaise ? `${rupees(p.refundedPaise)} refunded (${p.creditNotes.join(', ')})` : '', p.providerPaymentId ? `${p.provider} ${p.providerPaymentId}` : '',
].filter(Boolean).join(' · ');

export const MOVEMENT_TYPES = { grant: 'Given', spend: 'Spent', refund: 'Returned', expire: 'Expired', adjust: 'Corrected' };
export const AUDIT_AREAS = { admin: 'Administrators', pricing: 'Plans, packs and action costs', credits: 'Business credits', costs: 'Provider costs', customers: 'Users and businesses' };
