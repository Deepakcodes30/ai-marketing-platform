// Changing a live action cost directly in the database, the way the tests set up a situation. (The app itself changes it only through the Admin panel.)
const { CreditAction } = require('../../src/models');

const setPrice = async (actionKey, credits) => {
  await require('../../src/services/pricing/sync').run(); // what paid businesses bought is on record first, as the scheduled job would have done
  await CreditAction.update({ credits, provisional: false }, { where: { actionKey } });
};
module.exports = { setPrice };
