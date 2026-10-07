const h = require('../helpers/db');
const { start } = require('../helpers/http');
const { test, describe, before, after, beforeEach, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const env = require('../../src/config/env');
const email = require('../../src/services/email.service');
const ai = require('../../src/services/ai');
const geminiOrAnthropic = require(`../../src/services/ai/${env.ai.provider === 'anthropic' ? 'anthropic' : 'gemini'}.provider`);
const { analyzeLanguage } = require('../../src/services/customerLanguage.service');
const authService = require('../../src/services/auth.service');
const errorHandler = require('../../src/middlewares/errorHandler.middleware');

const LINK_TOKEN = 'rawTokenABCDEF0123456789abcdef0123456789';
let lines; let logs; let realError; let realLog; let srv;
before(async () => { srv = await start(); });
after(async () => { await srv.close(); await h.sequelize.close(); });
beforeEach(() => { lines = []; logs = []; realError = console.error; realLog = console.log; console.error = (...a) => lines.push(a.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(' ')); console.log = (...a) => logs.push(a.join(' ')); });
let saved;
afterEach(() => { console.error = realError; console.log = realLog; if (saved) { Object.assign(env, saved.env); env.email = saved.email; saved = null; } });
const mode = (nodeEnv, provider, extra = {}) => { saved = { env: { nodeEnv: env.nodeEnv }, email: env.email }; env.nodeEnv = nodeEnv; env.email = { ...env.email, provider, ...extra }; };
const events = () => lines.filter((l) => l.startsWith('{')).map((l) => JSON.parse(l));
const user = { email: 'priya.sharma@acme.test', name: 'Priya' };

describe('console email provider', () => {
  test('in development it prints the message (the existing workflow)', async () => {
    mode('development', 'console');
    await email.sendVerificationEmail(user, LINK_TOKEN);
    assert.ok(logs.join('\n').includes(LINK_TOKEN));
  });
  test('in production it prints NOTHING from the message, delivers nothing and says why', async () => {
    mode('production', 'console');
    await assert.rejects(email.sendPasswordResetEmail(user, LINK_TOKEN), (e) => e.code === 'EMAIL_NOT_CONFIGURED');
    assert.ok(![...logs, ...lines].join('\n').includes(LINK_TOKEN), 'the link is not in any log');
    assert.ok(![...logs, ...lines].join('\n').includes('priya.sharma'), 'nor is the address');
    assert.equal(events()[0].event, 'email_not_sent');
    assert.equal(events()[0].toDomain, 'acme.test');
  });
  test('the server refuses to start in production with it, and with a half-configured real provider', () => {
    mode('production', 'console');
    assert.throws(() => email.assertEmailReady(), /cannot be used in production/);
    mode('production', 'smtp', { smtp: {} });
    assert.throws(() => email.assertEmailReady(), /SMTP_HOST/);
    mode('production', 'resend', { resendApiKey: undefined });
    assert.throws(() => email.assertEmailReady(), /RESEND_API_KEY/);
    mode('production', 'carrierpigeon');
    assert.throws(() => email.assertEmailReady(), /not one of/);
    mode('development', 'console');
    assert.doesNotThrow(() => email.assertEmailReady());
    mode('production', 'resend', { resendApiKey: 're_x' });
    assert.doesNotThrow(() => email.assertEmailReady());
  });
});

describe('real providers', () => {
  test('SMTP sends the message through the transport and logs only the domain', async () => {
    const sent = [];
    email.providers.smtp = email.createSmtpProvider({ transport: { sendMail: async (m) => { sent.push(m); return { messageId: '<id@x>' }; } } });
    mode('production', 'smtp', { smtp: { host: 'smtp.test' }, from: 'App <no-reply@app.test>' });
    await email.sendVerificationEmail(user, LINK_TOKEN);
    assert.equal(sent.length, 1);
    assert.equal(sent[0].to, user.email);
    assert.ok(sent[0].text.includes(LINK_TOKEN));
    assert.equal(sent[0].from, 'App <no-reply@app.test>');
    const sentEvent = events().find((e) => e.event === 'email_sent');
    assert.equal(sentEvent.toDomain, 'acme.test');
    assert.ok(![...logs, ...lines].join('\n').includes(LINK_TOKEN));
  });
  test('an SMTP failure is logged as type and code only and surfaces as a clean 502', async () => {
    email.providers.smtp = email.createSmtpProvider({ transport: { sendMail: async () => { throw Object.assign(new Error(`550 mailbox ${user.email} rejected ${LINK_TOKEN}`), { name: 'Error', code: 'EENVELOPE', responseCode: 550 }); } } });
    mode('production', 'smtp', { smtp: { host: 'smtp.test' } });
    await assert.rejects(email.sendEmail({ to: user.email, subject: 's', text: LINK_TOKEN }), (e) => e.code === 'EMAIL_SEND_FAILED' && e.statusCode === 502);
    const failed = events().find((e) => e.event === 'email_failed');
    assert.equal(failed.smtpCode, 550);
    assert.ok(!lines.join('\n').includes('priya.sharma') && !lines.join('\n').includes(LINK_TOKEN));
  });
  test('Resend posts to the API with the key, and a failure keeps the status only', async () => {
    const calls = [];
    email.providers.resend = email.createResendProvider({ fetchImpl: async (url, init) => { calls.push({ url, init }); return calls.length === 1 ? { ok: true, status: 200 } : { ok: false, status: 422, text: async () => `invalid to ${user.email}` }; } });
    mode('production', 'resend', { resendApiKey: 're_key' });
    await email.sendEmail({ to: user.email, subject: 'Hello', text: 'hi' });
    assert.equal(calls[0].url, 'https://api.resend.com/emails');
    assert.equal(calls[0].init.headers.Authorization, 'Bearer re_key');
    assert.deepEqual(JSON.parse(calls[0].init.body).to, [user.email]);
    await assert.rejects(email.sendEmail({ to: user.email, subject: 'Hello', text: 'hi' }), (e) => e.code === 'EMAIL_SEND_FAILED');
    assert.equal(events().find((e) => e.event === 'email_failed').status, 422);
    assert.ok(!lines.join('\n').includes('priya.sharma'));
  });
});

describe('account flows when email delivery fails', () => {
  const failing = () => { email.providers.smtp = email.createSmtpProvider({ transport: { sendMail: async () => { throw new Error('smtp down'); } } }); mode('production', 'smtp', { smtp: { host: 'smtp.test' } }); };
  test('forgot-password and resend-verification answer the same whether or not the account exists (a delivery error must not reveal who is registered)', async () => {
    const real = await h.makeUser({ email: `real-${h.unique()}@example.test`, is_email_verified: 0 });
    const [{ email: realEmail }] = await h.sequelize.query('SELECT email FROM users WHERE id = ?', { replacements: [real.id], type: 'SELECT' });
    failing();
    await assert.doesNotReject(authService.forgotPassword(realEmail));
    await assert.doesNotReject(authService.forgotPassword('nobody@example.test'));
    await assert.doesNotReject(authService.resendVerificationEmail(realEmail));
    await assert.doesNotReject(authService.resendVerificationEmail('nobody@example.test'));
  });
  test('sign-up tells the person the account exists but the email failed', async () => {
    failing();
    const e = `new-${h.unique()}@example.test`;
    await assert.rejects(authService.signup({ name: 'New Person', email: e, password: 'Str0ng!Passw0rd' }), (err) => err.code === 'EMAIL_SEND_FAILED' && /account was created/.test(err.message));
    assert.equal(await h.models.User.count({ where: { email: e } }), 1);
  });
});

describe('provider log lines name the feature that asked', () => {
  test('text AI: the operation is read from the call stack', async () => {
    const ws = await h.makeWorkspace();
    for (let i = 0; i < 3; i += 1) await h.row('customer_language_entries', { organization_id: ws.org, content: `entry ${i}`, source_type: 'review' });
    const real = geminiOrAnthropic.generateText;
    geminiOrAnthropic.generateText = async () => { throw Object.assign(new Error('secret prompt echo'), { status: 529, name: 'OverloadedError' }); };
    try { await analyzeLanguage(ws.org, ws.owner.id).catch(() => {}); } finally { geminiOrAnthropic.generateText = real; }
    const e = events().find((x) => x.event === 'ai_provider_error');
    assert.equal(e.operation, 'customerLanguage');
    assert.equal(e.kind, 'text');
    assert.equal(e.status, 529);
  });
  test('an explicit operation wins, and a caller outside the services is "unknown", never blank', async () => {
    const real = geminiOrAnthropic.generateText;
    geminiOrAnthropic.generateText = async () => { throw new Error('x'); };
    try {
      await ai.generateText({ prompt: 'p', operation: 'nightlyDigest' }).catch(() => {});
      await ai.generateText({ prompt: 'p' }).catch(() => {});
    } finally { geminiOrAnthropic.generateText = real; }
    const ops = events().filter((x) => x.event === 'ai_provider_error').map((x) => x.operation);
    assert.deepEqual(ops, ['nightlyDigest', 'unknown']);
  });
  test('image and video calls are guarded the same way', async () => {
    const image = require('../../src/services/image');
    const imageProvider = require('../../src/services/image/gemini.provider');
    const real = imageProvider.generateImage;
    imageProvider.generateImage = async () => { throw Object.assign(new Error('prompt text and photo urls'), { status: 429 }); };
    try { await assert.rejects(image.generateImage({ prompt: 'secret product shot', operation: 'creativeGeneration' }), (e) => e.name === 'AiProviderError' && !e.message.includes('secret') && e.status === 429); } finally { imageProvider.generateImage = real; }
    const e = events().find((x) => x.kind === 'image');
    assert.equal(e.operation, 'creativeGeneration');
    assert.ok(!lines.join('\n').includes('secret product shot'));
  });
});

describe('the global error handler', () => {
  test('an unexpected error logs request id, route (no query) and a redacted message, never SQL parameters or the object', () => {
    const err = Object.assign(new Error(`Duplicate entry '${user.email}' for key 'users.email' access_token=abcdefghijklmnopqrstuvwxyz0123456789ABC`), { name: 'SequelizeUniqueConstraintError', sql: `INSERT INTO users VALUES ('${user.email}', 'hash')`, parameters: [user.email] });
    const res = { status() { return this; }, json() { return this; } };
    errorHandler(err, { id: 'req_1234abcd', method: 'POST', originalUrl: '/api/v1/auth/signup?token=abc' }, res, () => {});
    const e = events()[0];
    assert.equal(e.event, 'unhandled_error');
    assert.equal(e.requestId, 'req_1234abcd');
    assert.equal(e.path, '/api/v1/auth/signup');
    assert.equal(e.errorType, 'SequelizeUniqueConstraintError');
    assert.ok(Array.isArray(e.stack) && e.stack.length > 0);
    assert.ok(!lines.join('\n').includes('priya.sharma') && !lines.join('\n').includes('INSERT INTO') && !lines.join('\n').includes('abcdefghijklmnop'));
  });
});
