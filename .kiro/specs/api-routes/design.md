# Design Document: API Routes

## Overview

This feature puts an Express HTTP layer over the existing Ball-In models. It adds three files: `server/src/config.js`, `server/src/routes/api.js`, and `server/src/app.js`. No model file, schema, or frontend changes. The code is CommonJS with `'use strict'`, matching `server/src/models/*.js`.

Key decisions:

- **Thin routes.** Each route parses input, calls one model function, and returns the result. The routes never compute, convert, or round money. Integer cents pass through unchanged.
- **App factory.** `createApp(db)` takes the database as an argument so every test builds a fresh in-memory app. When `app.js` is run directly it opens a file database, seeds it, and listens.
- **Fee rate from config only.** `acceptOffer` receives `FEE_RATE_PERCENT` from `config.js`. A `feeRatePercent` in the request body is ignored, so a client cannot choose its own fee.
- **Decline needs a seller check (closes the gap deferred from the offer model).** `declineOffer` does not check who is declining. The decline route runs one SQL join from offer to listing to holding and compares `holding.user_id` with the requester before calling `declineOffer`. The check lives in the route because model files must not change. It reuses the name `ListingSellerMismatchError`, defined in `server/src/models/sale.js`, so clients see the same error for accept and decline.
- **Demo identity stub, not real authentication.** `getRequestUserId(req)` reads `X-User-Id`, then `body.userId`, and for the list route also `body.sellerUserId`. Anyone can claim any identity. This is acceptable for a hackathon demo and must be replaced by real authentication before any real use. A code comment in the helper says so.
- **Existence lookup for products.** `getPoolQuantity` returns 0 for an unknown product and `buyIntoInventory` would fail on a foreign key or return nonsense. The routes run `SELECT id FROM products WHERE id = ?` first and respond 404 `ProductNotFoundError`. This is request validation, not business logic. `ProductNotFoundError` is defined in `api.js`.
- **`InvalidFeeInputError` maps to 500.** The rate comes from server config, not the client. A bad rate is a server misconfiguration, not a client error, so the response is a generic 500 with no detail.
- **No leaking of internals.** Unrecognised errors return `{ error: 'InternalError', message: 'Internal server error' }`. The original message, name, and stack are not sent. The middleware logs the error to the server console with `console.error`.
- **Check order.** Path id validation runs first (400), then identity (401), then entity lookups and model calls. A request with both a bad id and no identity gets 400.
- **Out of scope:** frontend, real authentication, schema changes, model changes.

## Architecture

```mermaid
flowchart TD
    Client --> J[express.json]
    J -- malformed body --> EM
    J --> R[Api_Router]
    R --> V1[parse Path_Id: InvalidIdError 400]
    V1 --> V2[getRequestUserId: MissingUserIdError 401]
    V2 --> V3[product existence or decline join lookup]
    V3 --> M[Model function]
    M --> OK[2xx JSON]
    V1 -- error --> EM[Error_Middleware]
    V2 -- error --> EM
    V3 -- error --> EM
    M -- error --> EM
    EM --> ERR[mapped status and Error_Body]
```

Route table:

| Method and path | Identity | Model call | Success |
|---|---|---|---|
| `GET /products/:id/pool` | none | `getPoolQuantity` after product lookup | 200 `{ productId, poolQuantity }` |
| `POST /products/:id/buy` | required | `buyIntoInventory(db, productId, userId, quantity)` | 201 holding |
| `POST /holdings/:id/list` | required (also `sellerUserId`) | `createListing(db, holdingId, userId)` | 201 listing |
| `POST /listings/:id/offers` | required | `createOffer(db, listingId, userId, offerPriceCents)` | 201 offer |
| `POST /offers/:id/decline` | required, must be seller | `declineOffer(db, offerId)` after join check | 200 offer |
| `POST /offers/:id/accept` | required | `acceptOffer(db, offerId, userId, FEE_RATE_PERCENT)` | 200 sale |

## Components and Interfaces

### `server/src/config.js`

```js
'use strict';
module.exports = { FEE_RATE_PERCENT: 20 };
```

### `server/src/routes/api.js`

```js
'use strict';
const express = require('express');
const { FEE_RATE_PERCENT } = require('../config');
const { getPoolQuantity } = require('../models/product');
const { buyIntoInventory } = require('../models/inventory');
const { createListing } = require('../models/listing');
const { createOffer, declineOffer, OfferNotFoundError, ListingNotFoundError } = require('../models/offer');
const { acceptOffer, ListingSellerMismatchError } = require('../models/sale');

class InvalidIdError extends Error { constructor(m) { super(m); this.name = 'InvalidIdError'; } }
class MissingUserIdError extends Error { constructor(m) { super(m); this.name = 'MissingUserIdError'; } }
class ProductNotFoundError extends Error { constructor(m) { super(m); this.name = 'ProductNotFoundError'; } }

// DEMO ONLY: this is an identity stub, not authentication. Any caller can claim any user id.
function getRequestUserId(req, extraBodyFields = []) {
  const body = req.body || {};
  const candidates = [req.get('X-User-Id'), body.userId, ...extraBodyFields.map((f) => body[f])];
  const found = candidates.find((v) => v !== undefined && v !== null);
  if (typeof found !== 'string' || found.trim() === '') {
    throw new MissingUserIdError('A non-empty user id is required (X-User-Id header or body userId)');
  }
  return found;
}

function parsePathId(raw) {
  if (!/^[0-9]+$/.test(raw)) throw new InvalidIdError(`Invalid id: ${raw}`);
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1) throw new InvalidIdError(`Invalid id: ${raw}`);
  return n;
}

function createApiRouter(db) { /* routes per the table above, each calling next(err) on throw */ }

module.exports = { createApiRouter, getRequestUserId, parsePathId };
```

Decline lookup (single query):

```sql
SELECT o.id AS offer_id, l.id AS listing_id, h.user_id AS seller_id
FROM offers o
LEFT JOIN listings l ON l.id = o.listing_id
LEFT JOIN inventory_holdings h ON h.id = l.holding_id
WHERE o.id = ?
```

No row means `OfferNotFoundError`. A row with null `listing_id` means `ListingNotFoundError`. A `seller_id` different from the requester means `ListingSellerMismatchError`, thrown before `declineOffer` runs, so the offer stays `pending`. Because `ListingSellerMismatchError` is exported by `sale.js`, the route imports that class rather than defining a second one.

Express 5 handles errors thrown in synchronous handlers automatically, so route bodies can throw. All model calls are synchronous (better-sqlite3).

### `server/src/app.js`

```js
'use strict';
const express = require('express');
const { createApiRouter } = require('./routes/api');

const STATUS_BY_NAME = {
  InvalidQuantityError: 400, InvalidOfferPriceError: 400, InvalidIdError: 400,
  MissingUserIdError: 401,
  HoldingOwnershipError: 403, ListingSellerMismatchError: 403,
  HoldingNotFoundError: 404, ListingNotFoundError: 404, OfferNotFoundError: 404, ProductNotFoundError: 404,
  HoldingExhaustedError: 409, ListingNotOpenError: 409, OfferNotPendingError: 409,
};

function errorMiddleware(err, req, res, next) {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'InvalidJsonError', message: 'Request body is not valid JSON' });
  }
  const status = err && STATUS_BY_NAME[err.name];
  if (status) return res.status(status).json({ error: err.name, message: err.message });
  console.error(err);
  return res.status(500).json({ error: 'InternalError', message: 'Internal server error' });
}

function createApp(db) {
  const app = express();
  app.use(express.json());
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
  const port = process.env.PORT || 3000;
  createApp(db).listen(port, () => console.log(`Ball-In API listening on ${port}`));
}
```

`InvalidFeeInputError` is deliberately absent from `STATUS_BY_NAME`, so it takes the generic 500 path. A comment at that spot records the decision.

## Data Models

No schema or model changes. Request and response shapes:

| Route | Request body | Response body |
|---|---|---|
| buy | `{ quantity }` | `{ id, userId, productId, quantity, unitCostCents, totalCostCents, createdAt }` |
| list | none (identity only) | `{ id, holdingId, askingPriceCents, status, createdAt }` |
| offer | `{ offerPriceCents }` | `{ id, listingId, buyerId, offerPriceCents, status, createdAt }` |
| decline | none | offer with `status: 'declined'` |
| accept | none (any `feeRatePercent` ignored) | Sale_Record including `autoDeclinedOfferIds` |
| pool | none | `{ productId, poolQuantity }` |
| any error | n/a | `{ error, message }` |

All money fields are integer cents and are returned exactly as the models produce them.

## Error Handling

| Error name | Status | Source |
|---|---|---|
| `InvalidQuantityError`, `InvalidOfferPriceError`, `InvalidIdError` | 400 | models, `parsePathId` |
| `InvalidJsonError` | 400 | `express.json` parse failure |
| `MissingUserIdError` | 401 | `getRequestUserId` |
| `HoldingOwnershipError`, `ListingSellerMismatchError` | 403 | `createListing`, `acceptOffer`, decline route check |
| `HoldingNotFoundError`, `ListingNotFoundError`, `OfferNotFoundError`, `ProductNotFoundError` | 404 | models, route lookups |
| `HoldingExhaustedError`, `ListingNotOpenError`, `OfferNotPendingError` | 409 | models |
| `InvalidFeeInputError` and anything unrecognised | 500 `InternalError` | generic body, logged server-side |

Errors are matched by `err.name`, the convention the models already use, so no `instanceof` coupling to class identity is needed.

## Testing Strategy

Property-based testing does not apply. The routes are thin wrappers over already-tested models, and the behavior is a fixed mapping from request to status code. There is no transformation logic whose output varies meaningfully over a large input space. Example-based HTTP tests give full coverage of the specified behavior, so the Correctness Properties section is omitted.

Tests live in `server/test/api.test.js`, using `node:test`, `node:assert/strict`, and `supertest`. Each test builds `getDb(':memory:')`, `seed(db)`, and `createApp(db)`. Identity goes in the `X-User-Id` header unless a test targets the body fallback.

1. End-to-end happy path: pool 30, seller-1 buys 10 (201, `unitCostCents` 1500), pool 40, list (201, `open`), buyer-1 offers 2000 (201, `pending`), accept (200, `feeCents` 100, `netToSellerCents` 1900, `profitCents` 500, `fulfilled`), pool 39. The database holds 1 `sales` row, the offer `accepted`, the listing `sold`.
2. Decline authorization: an intruder gets 403 `ListingSellerMismatchError` and the offer stays `pending`; the buyer declining gets 403; the seller gets 200, the offer is `declined`, the listing stays `open`.
3. Accept ignores a body `feeRatePercent: 0`; `feeCents` remains 100.
4. Error mapping: quantity 0 gives 400; missing identity gives 401; path id `abc` gives 400; unknown product 999 on pool and buy gives 404; unknown offer accept gives 404; double accept gives 409 `OfferNotPendingError`; offer on a sold listing gives 409 `ListingNotOpenError`; non-owner listing gives 403 `HoldingOwnershipError`; malformed JSON gives 400 `InvalidJsonError`. Also a body-fallback test for `userId` and `sellerUserId`.
5. Non-leaking 500: an app over a database closed with `db.close()` returns 500 with `error: 'InternalError'` and message `Internal server error`.

The accept-offer scenario with the fee engine is already covered in `server/test/sale.test.js`, so the API tests check pass-through, not fee arithmetic variations.
