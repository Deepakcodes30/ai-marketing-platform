require('dotenv').config();

// No SQL in the logs by default, in ANY environment: Sequelize prints every statement WITH its values (emails, token hashes, captions), which is both noise and personal data in a
// log. Set DB_LOG=true to turn it on while debugging.
const logging = process.env.DB_LOG === 'true' ? console.log : false;

module.exports = {
  development: {
    logging,
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD || null,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    dialect: 'mysql',
  },
  // Used only by the automated tests (NODE_ENV=test). Refuses any database whose name doesn't contain "test", so the suite can never run against real data.
  // The guard runs only when the test config is actually read (NODE_ENV=test), never for development, staging or production.
  get test() {
    const name = process.env.DB_NAME || '';
    if (!/test/i.test(name)) throw new Error('Refusing to run tests: DB_NAME must contain "test" (got "' + name + '"). Set TEST_DB_NAME.');
    return {
      username: process.env.DB_USER,
      password: process.env.DB_PASSWORD || null,
      database: name,
      host: process.env.DB_HOST,
      port: process.env.DB_PORT,
      dialect: 'mysql',
      logging: false,
    };
  },
  staging: {
    logging,
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    dialect: 'mysql',
  },
  production: {
    logging,
    username: process.env.DB_USER,
    password: process.env.DB_PASSWORD,
    database: process.env.DB_NAME,
    host: process.env.DB_HOST,
    port: process.env.DB_PORT,
    dialect: 'mysql',
    // DB_SSL=false turns the encrypted connection OFF. Only for a database reached over a PRIVATE network that does not offer TLS (for example a platform's internal
    // address, like Railway's *.railway.internal). Anything reached over the public internet must keep the default.
    dialectOptions: process.env.DB_SSL === 'false' ? {} : {
      ssl: {
        require: true,
        rejectUnauthorized: true,
        // Most managed database providers (RDS, Cloud SQL, etc.) use
        // certificates already trusted by Node's built-in CA store, so
        // this is usually unnecessary - only set DB_SSL_CA if your
        // provider requires a custom CA bundle.
        ca: process.env.DB_SSL_CA || undefined,
      },
    },
  },
};
