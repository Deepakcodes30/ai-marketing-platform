#!/usr/bin/env node
// Administrator access, from the server's command line. There is no web route to any of this.
//   npm run admin -- bootstrap                       make the account in ADMIN_SUPER_EMAIL the FIRST Super Admin (once)
//   npm run admin -- list
//   npm run admin -- set-owner <email> --reason "why"   only when no primary owner is set: names the Super Admin nobody else can change
//   npm run admin -- reset-2fa <email> --reason "lost phone"     for a lost authenticator with no recovery codes
require('dotenv').config();
const team = require('../src/services/admin/team.service');
const { sequelize } = require('../src/models');

const args = process.argv.slice(2);
const flag = (name) => { const i = args.indexOf(`--${name}`); return i > -1 ? args[i + 1] : undefined; };

(async () => {
  console.log(`Database: ${sequelize.config.database} on ${sequelize.config.host}`);
  const [command, value] = args;
  if (command === 'bootstrap') {
    const { email, already } = await team.bootstrap(process.env.ADMIN_SUPER_EMAIL);
    if (already) console.log(`${email} is already Super Admin and the primary owner. Nothing was changed.`);
    else console.log(`${email} is now Super Admin and the primary owner. Sign in to the app, open /admin and set up two-factor sign-in.`);
    console.log('ADMIN_SUPER_EMAIL is not read by the server; you can remove it.');
  } else if (command === 'list') {
    for (const m of await team.members()) console.log(`${String(m.email).padEnd(36)} ${m.roleLabel.padEnd(18)} ${m.status.padEnd(10)} 2FA ${m.mfaEnabled ? 'on' : 'off'}${m.primaryOwner ? '  primary owner' : ''}`);
  } else if (command === 'set-owner') {
    const { email } = await team.setOwner(value, flag('reason'));
    console.log(`${email} is now the primary owner. No other administrator can change their access.`);
  } else if (command === 'reset-2fa') {
    const { email } = await team.resetMfaFromServer(value, flag('reason'));
    console.log(`Two-factor sign-in was reset for ${email}. They set it up again at their next admin sign-in.`);
  } else {
    console.log('Commands: bootstrap | list | set-owner <email> --reason "why" | reset-2fa <email> --reason "why"');
    process.exitCode = 1;
  }
})().catch((err) => { console.error(err.message); process.exitCode = 1; }).finally(() => sequelize.close());
