const express = require('express');
require('./utils/httpErrorLog.util'); // makes any logged axios error print as a summary, never the request or response body
const helmet = require('helmet');
const cors = require('cors');
const cookieParser = require('cookie-parser');
const path = require('path');
const env = require('./config/env');
const routes = require('./routes');
const errorHandler = require('./middlewares/errorHandler.middleware');
const { asksForReferences } = require('./utils/referenceKey.util');

const app = express();

// Must be set before any middleware that reads req.ip (rate limiting).
app.set('trust proxy', env.trustProxy);

app.use(require('./middlewares/requestId.middleware'));
app.use(helmet());
app.use(cors({ origin: env.clientUrl, credentials: true }));
// Payment webhooks are signed over the exact bytes sent, so their body must stay raw (this has to come before the JSON parser).
app.use('/api/v1/billing/webhooks', express.raw({ type: '*/*', limit: '1mb' }));
// Store webhooks (Shopify and others) are signed the same way, so they stay raw too.
app.use('/api/v1/stores/webhooks', express.raw({ type: '*/*', limit: '2mb' }));
app.use(express.json());
app.use(cookieParser());
app.use(
  '/uploads',
  // Helmet's default cross-origin-resource-policy is same-origin, which
  // would block the frontend (a different origin) and Meta's own
  // servers (fetching content to actually publish) from loading these
  // static assets directly - genuinely needs to be cross-origin here.
  (req, res, next) => {
    res.setHeader('Cross-Origin-Resource-Policy', 'cross-origin');
    next();
  },
  // Reference photos are private and are not kept here any more. One still waiting to be moved must not be served meanwhile.
  (req, res, next) => (asksForReferences(req.path) ? res.status(404).end() : next()),
  express.static(path.join(__dirname, '..', 'uploads'))
);

// "ok" stays for anything that only checks the process is up; "database" says whether it is as new as the code (see schemaStatus.service).
app.get('/health', async (req, res) => {
  const schema = await require('./services/schemaStatus.service').check().catch(() => null);
  const behind = schema && schema.pending && schema.pending.length;
  res.json({ status: 'ok', database: behind ? 'behind' : 'current', ...(behind ? { pendingMigrations: schema.pending.length } : {}) });
});

app.use('/api/v1', routes);

app.use((req, res) => {
  res.status(404).json({
    success: false,
    data: null,
    error: { code: 'NOT_FOUND', message: 'Route not found.' },
    meta: null,
  });
});

app.use(errorHandler);

module.exports = app;
