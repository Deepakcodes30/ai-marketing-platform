// npm run prices used to copy src/config/creditPrices.json into the database. Prices are now changed in the Admin panel, which keeps their history, protects
// paid terms and logs who changed what. This only says so, for anyone who still runs it.
console.error('Nothing was changed. Prices are managed in the Admin panel now:\n  plans          /admin/pricing\n  action costs, credit packs and credit rules   /admin/credits');
process.exitCode = 1;
