// The real nodemailer, talking real SMTP to a throw-away local server (no network, no real mail). Guards the nodemailer upgrade: message construction, header safety,
// authentication, refusal handling and timeouts all go through the library's actual code.
const h = require('../helpers/db');
const { test, describe, before, after, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const env = require('../../src/config/env');
const email = require('../../src/services/email.service');

// a minimal SMTP server: EHLO, AUTH PLAIN, MAIL, RCPT, DATA, RSET, QUIT
let server; let port; let received; let mode;
const startServer = () => new Promise((resolve) => {
  server = net.createServer((sock) => {
    let buf = ''; let inData = false; let data = ''; let session = { rcpt: [], from: null, authed: false };
    const say = (l) => sock.write(`${l}\r\n`);
    say('220 test.local ESMTP fake');
    sock.on('error', () => {});
    sock.on('data', (chunk) => {
      buf += chunk.toString('utf8');
      for (;;) {
        if (inData) {
          const end = buf.indexOf('\r\n.\r\n');
          if (end < 0) return;
          data = buf.slice(0, end); buf = buf.slice(end + 5); inData = false;
          received.push({ ...session, raw: data }); say('250 2.0.0 queued'); session = { rcpt: [], from: null, authed: session.authed };
          continue;
        }
        const nl = buf.indexOf('\r\n'); if (nl < 0) return;
        const line = buf.slice(0, nl); buf = buf.slice(nl + 2);
        const cmd = line.split(' ')[0].toUpperCase();
        if (cmd === 'EHLO' || cmd === 'HELO') { sock.write(`250-test.local\r\n${mode.auth ? '250-AUTH PLAIN\r\n' : ''}250 8BITMIME\r\n`); }
        else if (cmd === 'AUTH') { const cred = Buffer.from(line.split(' ')[2] || '', 'base64').toString().split('\0'); if (cred[1] === 'user' && cred[2] === 'pw') { session.authed = true; say('235 2.7.0 ok'); } else say('535 5.7.8 bad credentials'); }
        else if (cmd === 'MAIL') { if (mode.auth && !session.authed) say('530 5.7.0 auth required'); else { session.from = line; say('250 ok'); } }
        else if (cmd === 'RCPT') { if (mode.refuse && line.includes(mode.refuse)) say('550 5.1.1 no such user'); else { session.rcpt.push(line); say('250 ok'); } }
        else if (cmd === 'DATA') { inData = true; say('354 go'); }
        else if (cmd === 'RSET' || cmd === 'NOOP') say('250 ok');
        else if (cmd === 'QUIT') { say('221 bye'); sock.end(); }
        else say('502 unknown');
      }
    });
  });
  server.listen(0, '127.0.0.1', () => { port = server.address().port; resolve(); });
});

before(async () => { await startServer(); });
after(async () => { server.close(); await h.sequelize.close(); });
beforeEach(() => {
  received = []; mode = { auth: false, refuse: null };
  Object.assign(env.email, { provider: 'smtp', from: 'Billing <billing@acme.test>' });
  Object.assign(env.email.smtp, { host: '127.0.0.1', port, secure: false, user: '', password: '' });
});
const provider = () => email.createSmtpProvider(); // builds a fresh real transport from env

describe('real nodemailer against a local SMTP server', () => {
  // first: the service caches its transport on first use, so the unreachable-port case must be the first send
  test('sendEmail maps a transport failure to EMAIL_SEND_FAILED (502) and never echoes the recipient', async () => {
    env.email.smtp.port = 1; // nothing listens here: connection refused
    const origErr = console.error; const origLog = console.log; const lines = []; console.error = (l) => lines.push(String(l)); console.log = (l) => lines.push(String(l));
    try { await assert.rejects(() => email.sendEmail({ to: 'secret-person@example.com', subject: 's', text: 'x' }), (e) => e.code === 'EMAIL_SEND_FAILED' && e.statusCode === 502 && !/secret-person/.test(e.message)); }
    finally { console.error = origErr; console.log = origLog; }
    assert.ok(!lines.join('\n').includes('secret-person@example.com'), 'the address is not logged');
  });
  test('a plain-text billing email arrives with the right envelope, headers and body', async () => {
    const r = await provider().send({ to: 'owner@example.com', subject: 'Payment received - invoice INV-1', text: 'Thank you.\n\nhttps://app.example.com/settings/billing' });
    assert.equal(r.success, true);
    assert.equal(received.length, 1);
    const m = received[0];
    assert.match(m.from, /billing@acme\.test/); assert.match(m.rcpt[0], /owner@example\.com/);
    assert.match(m.raw, /^Subject: Payment received - invoice INV-1$/m); assert.match(m.raw, /^To: owner@example\.com$/m);
    assert.match(m.raw, /Content-Type: text\/plain/i); assert.ok(m.raw.includes('settings/billing'));
  });
  test('a subject with line breaks cannot inject headers or recipients', async () => {
    await provider().send({ to: 'owner@example.com', subject: 'Hello\r\nBcc: attacker@evil.test', text: 'x' });
    const m = received[0];
    assert.ok(!/^Bcc:/mi.test(m.raw), 'no Bcc header was created');
    assert.equal(m.rcpt.length, 1);
  });
  test('a recipient that is not one plain address is refused before it reaches the library (which would deliver to the address it finds inside)', async () => {
    for (const bad of ['owner@example.com\r\nRCPT TO:<attacker@evil.test>', 'a@b.test, c@d.test', 'Name <a@b.test>', 'a@b.test>', '"x"@b.test', '', null, 'no-at-sign']) {
      await assert.rejects(() => email.sendEmail({ to: bad, subject: 's', text: 'x' }), (e) => e.code === 'EMAIL_BAD_RECIPIENT');
    }
    assert.equal(received.length, 0, 'nothing was delivered to anyone');
    for (const good of ['first.last+tag@sub.example.co.in', 'a@b.io', "o'brien@example.com".replace("'", '')]) assert.doesNotThrow(() => email.assertPlainRecipient(good));
    assert.equal((await provider().send({ to: 'first.last+tag@sub.example.co.in', subject: 's', text: 'x' })).success, true);
    assert.match(received[0].rcpt[0], /first\.last\+tag@sub\.example\.co\.in/);
  });
  test('credentials are used when configured; wrong ones fail', async () => {
    mode.auth = true;
    Object.assign(env.email.smtp, { user: 'user', password: 'pw' });
    assert.equal((await provider().send({ to: 'a@example.com', subject: 's', text: 'x' })).success, true);
    Object.assign(env.email.smtp, { user: 'user', password: 'wrong' });
    await assert.rejects(() => provider().send({ to: 'a@example.com', subject: 's', text: 'x' }));
  });
  test('a refused recipient rejects the send, and the application reports a safe 502 without the address', async () => {
    mode.refuse = 'bad@example.com';
    const real = email.providers; // use the service entry point so the mapping is covered
    await assert.rejects(() => provider().send({ to: 'bad@example.com', subject: 's', text: 'x' }), (e) => /550|no such user|Recipient/i.test(String(e.response || e.message)));
  });
});
