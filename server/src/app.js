'use strict';

const path = require('path');
const express = require('express');
const { createApiRouter } = require('./routes/api');

const STATUS_BY_NAME = {
  InvalidQuantityError: 400,
  InvalidOfferPriceError: 400,
  InvalidIdError: 400,
  InvalidQueryError: 400,
  MissingUserIdError: 401,
  HoldingOwnershipError: 403,
  ListingSellerMismatchError: 403,
  HoldingNotFoundError: 404,
  ListingNotFoundError: 404,
  OfferNotFoundError: 404,
  ProductNotFoundError: 404,
  HoldingExhaustedError: 409,
  ListingNotOpenError: 409,
  OfferNotPendingError: 409,
  // InvalidFeeInputError is deliberately absent: the fee rate comes from
  // server config, so a bad rate is a server misconfiguration, not a client
  // error. It takes the generic 500 path below with no detail in the response.
};

// eslint-disable-next-line no-unused-vars
function errorMiddleware(err, req, res, next) {
  if (res.headersSent) return next(err);

  if (err && err.type === 'entity.parse.failed') {
    return res
      .status(400)
      .json({ error: 'InvalidJsonError', message: 'Request body is not valid JSON' });
  }

  const status = err && Object.prototype.hasOwnProperty.call(STATUS_BY_NAME, err.name)
    ? STATUS_BY_NAME[err.name]
    : undefined;
  if (status) {
    return res.status(status).json({ error: err.name, message: err.message });
  }

  console.error(err);
  return res.status(500).json({ error: 'InternalError', message: 'Internal server error' });
}

function createApp(db) {
  const app = express();
  app.use(express.json());
  app.use(express.static(path.join(__dirname, '../public')));
  app.use('/', createApiRouter(db));
  app.use(errorMiddleware);
  return app;
}

module.exports = { createApp };

if (require.main === module) {
  const { getDb } = require('./db');
  const { seed } = require('./db/seed');
  const db = getDb(process.env.DB_PATH || 'ball-in.db');
  seed(db);
  const port = Number(process.env.PORT) || 3000;
  const server = createApp(db).listen(port, () => {
    console.log(`Ball-In API listening on http://localhost:${port}`);
  });

  process.on('SIGTERM', () => {
    server.close(() => process.exit(0));
  });
}
