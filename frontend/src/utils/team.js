// Team and invitations (Settings > Workspace > Team). Pure helpers: nothing here talks to the network.
// The server decides who may do what; these only decide what to offer, using the same rules, so nobody is shown a button that will be refused.
import { adminDestination } from './admin';

export const ROLE_LABEL = { owner: 'Owner', admin: 'Admin', editor: 'Editor', viewer: 'Viewer' };
export const ROLE_HELP = {
  owner: 'Everything, including billing and approving ad spend.',
  admin: 'Manages the team and the business details, and does everything an editor does.',
  editor: 'Creates, edits and publishes content, connects accounts and uses the AI tools.',
  viewer: 'Can look at everything but cannot change, send or spend anything.',
};
export const roleLabel = (r) => ROLE_LABEL[String(r || '').toLowerCase()] || '';

const ASSIGNABLE = { owner: ['admin', 'editor', 'viewer'], admin: ['editor', 'viewer'] };
const lower = (r) => String(r || '').toLowerCase();

// The roles this person may give to others (the owner: admin, editor, viewer; an admin: editor, viewer; anyone else: none).
export const assignableRoles = (myRole) => ASSIGNABLE[lower(myRole)] || [];
export const canManageTeam = (myRole) => assignableRoles(myRole).length > 0;

// May I change this member's role? (not mine, not an owner's, and only among the roles I can give)
export const canChangeRole = (myRole, member) => !!member && !member.isYou && member.role !== 'owner' && assignableRoles(myRole).includes(member.role);
// May I remove this member, or leave? An owner can never leave; a manager removes people they could also invite.
export const canRemove = (myRole, member) => {
  if (!member || member.role === 'owner') return false;
  return member.isYou ? true : assignableRoles(myRole).includes(member.role);
};

export const isOpen = (invitation) => !!invitation && invitation.status === 'pending';
export const invitationStatusText = (invitation) => (invitation && invitation.status === 'expired' ? 'Expired' : 'Waiting for them to accept');

// What to tell the person after sending or re-sending an invitation.
export const sentMessage = (result, email) => (result && result.emailSent === false
  ? `The invitation for ${email} is saved, but the email could not be sent. Use "Send again" in a moment.`
  : `Invitation sent to ${email}.`);

export const validEmail = (e) => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(String(e || '').trim());

// The invitation link is opened before the person has an account or is signed in, and signing up means a trip through their email. So the link's
// token is kept in this browser until it has been used, and sign-in sends them back to accept it.
const KEY = 'pendingInviteToken';
export const rememberInvite = (token) => { try { if (token) window.localStorage.setItem(KEY, token); } catch { /* storage blocked: the emailed link still works */ } };
export const pendingInvite = () => { try { return window.localStorage.getItem(KEY) || ''; } catch { return ''; } };
export const forgetInvite = () => { try { window.localStorage.removeItem(KEY); } catch { /* nothing to do */ } };
export const acceptPath = (token) => `/accept-invite?token=${encodeURIComponent(token)}`;

// The page the person lands on after signing in: their invitation if one is waiting, then an Admin panel page they were on their way to, otherwise the dashboard.
export const afterLoginPath = () => { const t = pendingInvite(); return t ? acceptPath(t) : (adminDestination() || '/dashboard'); };

// Plain words for the answers the server gives when an invitation cannot be used.
export const inviteProblem = (state) => ({
  expired: 'This invitation has expired. Ask the person who invited you to send a new one.',
  revoked: 'This invitation was cancelled. Ask the person who invited you to send a new one.',
  accepted: 'This invitation has already been used.',
}[state] || '');
