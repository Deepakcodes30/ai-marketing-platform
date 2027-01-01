const env = require('../config/env');
const AppError = require('../errors/AppError');
const { describeProviderError, emit } = require('../utils/aiLog.util');
const { getRequestId } = require('../utils/requestContext.util');

// Every provider implements the same interface: send({ to, subject, html, text }). Which one runs is EMAIL_PROVIDER:
//   console  development only: prints the whole message (verification and password-reset LINKS) to the terminal
//   smtp     any SMTP server (SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USER, SMTP_PASSWORD)
//   resend   Resend's HTTP API (RESEND_API_KEY)
// What is logged about a send is never the message: no body, no links, no full address (see describeSend).

const domainOf = (address) => String(address || '').split('@')[1] || 'unknown';
const describeSend = ({ to, subject }) => ({ toDomain: domainOf(to), subject: String(subject || '').slice(0, 80) });

const isProduction = () => env.nodeEnv === 'production';

const consoleProvider = {
  name: 'console',
  send: async ({ to, subject, html, text }) => {
    // A reset link in a log file is a working credential. Printing the message is a development convenience only.
    if (isProduction()) {
      emit({ event: 'email_not_sent', requestId: getRequestId(), provider: 'console', reason: 'the console provider prints message bodies and is disabled in production; set EMAIL_PROVIDER to smtp or resend', ...describeSend({ to, subject }) });
      throw new AppError('Email delivery is not configured on this server.', 503, 'EMAIL_NOT_CONFIGURED');
    }
    console.log('\n--- EMAIL (console provider, development only) ---');
    console.log('To:', to);
    console.log('Subject:', subject);
    console.log(text || html);
    console.log('--- END EMAIL ---\n');
    return { success: true };
  },
};

// transport is injectable so tests never open a socket
const createSmtpProvider = ({ transport } = {}) => {
  let cached = transport;
  const get = () => {
    if (!cached) {
      // eslint-disable-next-line global-require
      cached = require('nodemailer').createTransport({
        host: env.email.smtp.host,
        port: env.email.smtp.port,
        secure: env.email.smtp.secure,
        auth: env.email.smtp.user ? { user: env.email.smtp.user, pass: env.email.smtp.password } : undefined,
        connectionTimeout: 10000, greetingTimeout: 10000, socketTimeout: 20000,
      });
    }
    return cached;
  };
  return {
    name: 'smtp',
    send: async ({ to, subject, html, text }) => {
      const info = await get().sendMail({ from: env.email.from, to, subject, text, html });
      return { success: true, id: info && info.messageId };
    },
  };
};

const createResendProvider = ({ fetchImpl = fetch } = {}) => ({
  name: 'resend',
  send: async ({ to, subject, html, text }) => {
    const res = await fetchImpl('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.email.resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.email.from, to: [to], subject, ...(text ? { text } : {}), ...(html ? { html } : {}) }),
      signal: AbortSignal.timeout(10000),
    });
    if (!res.ok) {
      // the status is all that is kept: the body can echo the recipient and message
      const err = new Error(`Resend answered HTTP ${res.status}`);
      err.status = res.status;
      err.name = 'ResendError';
      throw err;
    }
    return { success: true };
  },
});

const providers = {
  console: consoleProvider,
  smtp: createSmtpProvider(),
  resend: createResendProvider(),
};

const activeProvider = () => providers[env.email.provider] || consoleProvider;

// Refuses to start a server whose email setup cannot work. Called at startup; throws with what to fix.
const assertEmailReady = () => {
  const name = env.email.provider;
  if (!providers[name]) throw new Error(`EMAIL_PROVIDER "${name}" is not one of: ${Object.keys(providers).join(', ')}.`);
  if (name === 'console' && isProduction()) {
    throw new Error('EMAIL_PROVIDER=console cannot be used in production: it prints verification and password-reset links to the log and delivers nothing. Set EMAIL_PROVIDER to smtp or resend.');
  }
  if (name === 'smtp' && !env.email.smtp.host) throw new Error('EMAIL_PROVIDER=smtp needs SMTP_HOST (and usually SMTP_PORT, SMTP_USER, SMTP_PASSWORD).');
  if (name === 'resend' && !env.email.resendApiKey) throw new Error('EMAIL_PROVIDER=resend needs RESEND_API_KEY.');
};

const describeEmail = () => (env.email.provider === 'console'
  ? `[email] provider: console (development only${isProduction() ? ' - NOT allowed in production' : ': messages are printed to this terminal'})`
  : `[email] provider: ${env.email.provider}`);

// The recipient must be ONE plain address. The mail library accepts "Name <a@b>" lists and would deliver to whatever address it can find inside a longer string, so anything
// that is not a bare address (spaces, angle brackets, commas, quotes, line breaks) is refused before it gets near the library.
const PLAIN_ADDRESS = /^[^\s<>,;"'()\\@]+@[^\s<>,;"'()\\@]+$/;
const assertPlainRecipient = (to) => {
  if (typeof to !== 'string' || to.length > 254 || !PLAIN_ADDRESS.test(to)) throw new AppError('The recipient address is not valid.', 400, 'EMAIL_BAD_RECIPIENT');
};

const sendEmail = async (message) => {
  assertPlainRecipient(message && message.to);
  const provider = activeProvider();
  try {
    const result = await provider.send(message);
    if (provider.name !== 'console') emit({ event: 'email_sent', requestId: getRequestId(), provider: provider.name, ...describeSend(message) });
    return result;
  } catch (err) {
    if (err instanceof AppError) throw err;
    const info = describeProviderError(err);
    emit({ event: 'email_failed', requestId: getRequestId(), provider: provider.name, errorType: info.errorType, status: info.status, smtpCode: typeof err.responseCode === 'number' ? err.responseCode : undefined, ...describeSend(message) });
    throw new AppError('We could not send the email right now.', 502, 'EMAIL_SEND_FAILED');
  }
};

const sendVerificationEmail = async (user, rawToken) => {
  const verifyUrl = `${env.clientUrl}/verify-email?token=${rawToken}`;
  return sendEmail({
    to: user.email,
    subject: 'Verify your email address',
    text: `Hi ${user.name},\n\nVerify your email by visiting:\n${verifyUrl}\n\nThis link expires in ${env.tokens.emailVerificationExpiryHours} hours.`,
  });
};

const sendPasswordResetEmail = async (user, rawToken) => {
  const resetUrl = `${env.clientUrl}/reset-password?token=${rawToken}`;
  return sendEmail({
    to: user.email,
    subject: 'Reset your password',
    text: `Hi ${user.name},\n\nReset your password by visiting:\n${resetUrl}\n\nThis link expires in ${env.tokens.resetPasswordExpiryMin} minutes. If you didn't request this, you can safely ignore this email.`,
  });
};

// An invitation to join a business. The link is a credential: it is in the message only, never logged.
const sendInvitationEmail = async ({ to, organizationName, inviterName, role, rawToken }) => {
  const url = `${env.clientUrl}/accept-invite?token=${rawToken}`;
  return sendEmail({
    to,
    subject: `${inviterName} invited you to ${organizationName}`,
    text: `${inviterName} invited you to join ${organizationName} as ${{ admin: 'an admin', editor: 'an editor', viewer: 'a viewer' }[role] || 'a team member'}.\n\nAccept the invitation:\n${url}\n\nUse the email address this message was sent to (${to}). If you do not have an account yet, create one with that address first. The link expires in ${env.tokens.invitationExpiryDays} days. If you were not expecting this, you can ignore it.`,
  });
};

// An invitation to the Admin panel. The link is a credential: it is in the message only, never logged.
const sendAdminInvitationEmail = async ({ to, inviterName, roleLabel, rawToken }) => sendEmail({
  to,
  subject: 'You are invited to the Admin panel',
  text: `${inviterName} invited you to the Admin panel as ${roleLabel}.\n\nOpen this link, then sign in (or sign up) with this email address:\n${env.clientUrl}/admin/accept?token=${rawToken}\n\nThe link works once and expires in 72 hours. If you were not expecting it, ignore this email.`,
});
const sendAdminSecurityEmail = async ({ to, what }) => sendEmail({
  to,
  subject: 'Security notice for your admin access',
  text: `${what}\n\nIf this was not you, tell a Super Admin and change your password now.`,
});

module.exports = { sendAdminInvitationEmail, sendAdminSecurityEmail, sendEmail, sendInvitationEmail, assertPlainRecipient, sendVerificationEmail, sendPasswordResetEmail, assertEmailReady, describeEmail, createSmtpProvider, createResendProvider, providers };
