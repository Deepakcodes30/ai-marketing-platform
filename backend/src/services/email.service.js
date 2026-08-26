const env = require('../config/env');

// Every provider implements the same interface: send({ to, subject, html, text }).
// This is what lets us swap in Resend/SES/Postmark later without touching
// anything that calls sendEmail / sendVerificationEmail / sendPasswordResetEmail.

const consoleProvider = {
  send: async ({ to, subject, html, text }) => {
    console.log('\n--- EMAIL (console provider) ---');
    console.log('To:', to);
    console.log('Subject:', subject);
    console.log(text || html);
    console.log('--- END EMAIL ---\n');
    return { success: true };
  },
};

// Register real providers here as they're implemented, e.g.:
// const resendProvider = require('./providers/resend.provider');
const providers = {
  console: consoleProvider,
};

const activeProvider = providers[env.email.provider] || consoleProvider;

const sendEmail = async ({ to, subject, html, text }) => {
  return activeProvider.send({ to, subject, html, text });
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

module.exports = { sendEmail, sendVerificationEmail, sendPasswordResetEmail };
