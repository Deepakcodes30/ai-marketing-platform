// Undoing one of the Admin panel's migrations can delete records that exist nowhere else. Such an undo stops, before it changes anything, until somebody has said that the
// database was backed up: CONFIRM_DATABASE_BACKUP=yes, in the environment or in .env, to be removed again afterwards. With nothing to lose it just runs.
// `losses`: [[what, 'SELECT COUNT(*) AS n ...']]
const assertBackup = async (sequelize, losses) => {
  const lost = [];
  for (const [what, sql] of losses) {
    const [[{ n }]] = await sequelize.query(sql);
    if (Number(n)) lost.push(`${n} ${what}`);
  }
  if (!lost.length || process.env.CONFIRM_DATABASE_BACKUP === 'yes') return;
  throw new Error(`STOPPED, nothing was changed. Undoing this deletes for good: ${lost.join(', ')}. Back up the database first, then run it again with CONFIRM_DATABASE_BACKUP=yes (see "Going back" in DEPLOY.md).`);
};

module.exports = { assertBackup };
