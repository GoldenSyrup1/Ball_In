# Design Document: Frontend

## Overview

This feature adds a static demo UI and three read-only GET routes. The routes go into `server/src/routes/api.js`, the static mount and one error mapping go into `server/src/app.js`, and the UI is three files in `server/public/`: `index.html`, `app.js`, and `style.css`. No model file, schema, or authentication changes. Server code is CommonJS with `'use strict'`, matching the existing files. Browser code is vanilla JavaScript with no framework, no build step, and no external assets.

Key decisions:

- **Read routes are plain SELECTs.** `GET /holdings`, `GET /listings`, and `GET /offers` join tables and rename columns, nothing more. Money columns pass through as integer cents.
- **Seller is derived by a join.** `listings` has no seller column. Every query that needs a seller joins `listings.holding_id` to `inventory_holdings.id` and reads `user_id`. `GET /offers` also returns the holding `unit_cost_cents` so the UI can flag a below-cost offer before the seller accepts.
- **Query validation uses a new `InvalidQueryError`.** It is defined in `api.js`, mapped to 400 in `app.js`, and follows the existing name-based error mapping. Query validation runs before identity, so a bad `role` with no identity gets 400.
- **`GET /listings` needs no identity.** It is a public marketplace view; the UI uses `sellerId` to hide offer controls on the caller's own listings.
- **Static mount before the router.** `express.static` serves `server/public` at `/`, so `GET /` returns `index.html`. API paths do not collide with the static file names.
- **Fee rate stays on the server.** The UI never sends or shows a configurable rate. It displays what the sale response contains.
- **Integer-only money in the browser.** `formatCents` uses `Math.trunc`, `%`, and `padStart`. `parseDollarsToCents` matches a regex and builds cents from the digit groups with integer arithmetic. The code uses no `parseFloat`, no `toFixed`, and no `/ 100` or `* 100`.
- **Safe rendering.** All API data is written with `textContent` or `createElement`. User ids and error messages are untrusted.
- **Refresh everything after every action.** One `refresh()` function refetches all five data sections. The UI keeps no client-side copy of server state beyond the last sale response.
- **Out of scope:** frameworks, build tooling, real authentication, schema changes, model changes, and frontend unit tests.

## Architecture

```mermaid
flowchart TD
    Browser --> S[express.static server/public]
    Browser --> J[express.json]
    S -- GET / --> HTML[index.html, app.js, style.css]
    J --> R[Api_Router]
    R --> RO[GET holdings, listings, offers: SELECT only]
    R --> WR[existing POST routes]
    RO -- InvalidQueryError, MissingUserIdError --> EM[Error_Middleware]
    WR --> EM
    EM --> ERR[mapped status and Error_Body]
```

Frontend data flow:

```mermaid
sequenceDiagram
    participant U as User
    participant UI as app.js
    participant API as Express API
    U->>UI: press button
    UI->>UI: disable button
    UI->>API: api(method, path, body) with X-User-Id
    API-->>UI: JSON or Error_Body
    UI->>UI: show result or "error: message"
    UI->>API: refresh(): pool, holdings, listings, offers x2
    UI->>UI: render sections, re-enable controls
```

New route table:

| Method and path | Identity | Query | Success |
|---|---|---|---|
| `GET /holdings` | required | none | 200 array of Holding_Item |
| `GET /listings` | none | `status` optional, one of `open`, `sold`, `cancelled`, default `open` | 200 array of Listing_Item |
| `GET /offers` | required | `role` required, `seller` or `buyer` | 200 array of Offer_Item |

## Components and Interfaces

### `server/src/routes/api.js` additions

```js
class InvalidQueryError extends Error {
  constructor(msg) { super(msg); this.name = 'InvalidQueryError'; }
}

const LISTING_STATUSES = ['open', 'sold', 'cancelled'];

// inside createApiRouter(db):
router.get('/holdings', (req, res) => {
  const userId = getRequestUserId(req);
  const rows = db.prepare(
    `SELECT id, product_id, quantity, unit_cost_cents, created_at
     FROM inventory_holdings
     WHERE user_id = ? AND quantity > 0
     ORDER BY id ASC`
  ).all(userId);
  res.status(200).json(rows.map((r) => ({
    id: r.id, productId: r.product_id, quantity: r.quantity,
    unitCostCents: r.unit_cost_cents, createdAt: r.created_at,
  })));
});

router.get('/listings', (req, res) => {
  const status = req.query.status === undefined ? 'open' : req.query.status;
  if (typeof status !== 'string' || !LISTING_STATUSES.includes(status)) {
    throw new InvalidQueryError(`status must be one of: ${LISTING_STATUSES.join(', ')}`);
  }
  const rows = db.prepare(
    `SELECT l.id, l.holding_id, h.product_id, h.user_id AS seller_id,
            l.asking_price_cents, l.status, l.created_at
     FROM listings l JOIN inventory_holdings h ON h.id = l.holding_id
     WHERE l.status = ?
     ORDER BY l.id ASC`
  ).all(status);
  res.status(200).json(rows.map(/* camelCase mapping */));
});

router.get('/offers', (req, res) => {
  const role = req.query.role;
  if (role !== 'seller' && role !== 'buyer') {
    throw new InvalidQueryError('role must be "seller" or "buyer"');
  }
  const userId = getRequestUserId(req);
  const column = role === 'seller' ? 'h.user_id' : 'o.buyer_id';
  // `column` is chosen from two constants above, never from request data.
  const rows = db.prepare(
    `SELECT o.id, o.listing_id, o.buyer_id, h.user_id AS seller_id,
            o.offer_price_cents, h.unit_cost_cents, o.status, o.created_at
     FROM offers o
     JOIN listings l ON l.id = o.listing_id
     JOIN inventory_holdings h ON h.id = l.holding_id
     WHERE o.status = 'pending' AND ${column} = ?
     ORDER BY o.id ASC`
  ).all(userId);
  res.status(200).json(rows.map(/* camelCase mapping */));
});
```

`InvalidQueryError` is added to the module exports. The `req.query.status` check also rejects array values such as `?status=open&status=sold`, because `typeof` is not `'string'`.

### `server/src/app.js` changes

```js
const path = require('path');
// STATUS_BY_NAME gains:  InvalidQueryError: 400,
// createApp gains, after express.json() or before it, and before the router:
app.use(express.static(path.join(__dirname, '../public')));
app.use('/', createApiRouter(db));
```

No other change to `app.js`.

### `server/public/index.html`

A single page with the title `Ball-In Demo`. It loads `style.css` and `app.js` with relative URLs. Structure, in order:

- Header with the User_Picker (`<select id="user-picker">` with `seller-1`, `buyer-1`, `buyer-2`) and a label reading "Demo identity switcher, not a login".
- `<div id="message" role="alert">` for errors.
- Sections with fixed ids: `#pool`, `#buy`, `#holdings`, `#listings`, `#seller-offers`, `#buyer-offers`, `#sale-card`. Each has a heading and an empty container that `app.js` fills.
- The buy section holds `<input id="buy-qty">` and `<button id="buy-btn">`, and a `#buy-result` line.

### `server/public/app.js` (browser, no modules)

Wrapped in an IIFE with `'use strict'`. Exposes nothing globally.

```js
const PRODUCT_ID = 1;

function formatCents(c) {
  const neg = c < 0;
  const abs = neg ? -c : c;
  const dollars = Math.trunc(abs / 100);
  const cents = abs % 100;
  return (neg ? '-' : '') + '$' + String(dollars) + '.' + String(cents).padStart(2, '0');
}
```

`Math.trunc(abs / 100)` and `abs % 100` on an integer give the exact whole dollars and cents, so no rounding occurs. This is the only division by 100 in the file. Requirement 16.5 is verified by searching `app.js` for `parseFloat`, `toFixed`, and `* 100`.

```js
const DOLLAR_RE = /^(\d+)(?:\.(\d{1,2}))?$/;
function parseDollarsToCents(text) {
  const m = DOLLAR_RE.exec(text.trim());
  if (!m) return null;                       // caller shows the inline error
  const frac = (m[2] || '').padEnd(2, '0');  // "5" -> "50", "" -> "00"
  return Number(m[1] + frac);                // digit concatenation: "20"+"50" -> 2050
}
```

Concatenating the digit strings avoids all multiplication. A result that is not a safe integer, or is 0, is rejected by the caller with an inline error. A leading `-`, an exponent, a comma, or a third decimal digit fails the regex.

```js
async function api(method, path, body) {
  let res;
  try {
    res = await fetch(path, {
      method,
      headers: { 'X-User-Id': currentUser(), ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  } catch (e) { throw new Error('NetworkError: could not reach the server'); }
  let data;
  try { data = await res.json(); } catch (e) { throw new Error(`BadResponse: status ${res.status}, body is not JSON`); }
  if (!res.ok) throw new Error(`${data.error || 'Error'}: ${data.message || res.status}`);
  return data;
}
```

The thrown message already has the form `error: message`, so `showError(err)` writes `err.message` into `#message` with `textContent`.

Other functions:

| Function | Role |
|---|---|
| `currentUser()` | Returns the User_Picker value. |
| `showError(err)` / `clearError()` | Write or clear `#message` with `textContent`. |
| `refresh()` | Runs `Promise.all` over pool, holdings, listings, seller offers, buyer offers, then calls the render functions. A failure goes to `showError`. |
| `render*()` | Build rows with `createElement`, `textContent`, and `appendChild`. Replace the container children with `replaceChildren`. |
| `act(button, fn)` | Disables the button, awaits `fn()`, clears or shows the error, then runs `refresh()` and re-enables the button in a `finally`. All action handlers go through it. |
| `renderSale(sale)` | Fills `#sale-card`. Adds a `fee-highlight` class and a label when `profitCents <= 0`: `No fee: sold at a loss` when negative, `No fee: no profit` when zero. |

Row rendering rules:

- Holdings row: quantity, unit cost via `formatCents`, a List this button.
- Listing row: seller id, asking price. When `sellerId !== currentUser()`, an offer-price text input and a Make offer button. The handler calls `parseDollarsToCents`; a `null` result shows `error: InvalidOfferInput: ...` and sends nothing.
- Seller offer row: buyer id, offer price, unit cost, a `below cost` badge when `offerPriceCents <= unitCostCents`, Accept and Decline buttons.
- Buyer offer row: listing id and offer price only.
- Changing the User_Picker clears `#sale-card` and calls `refresh()`.

The buy handler sends `quantity` as `Number(raw)` when `raw` matches `/^\d+$/`, and as the raw string otherwise, so the server's `InvalidQuantityError` is the message the user sees for `0`, empty, or text.

### `server/public/style.css`

Plain CSS: layout, section cards, `.badge-below-cost`, `.fee-highlight` (high-contrast background), `#message` styling, and `button:disabled`. No external fonts or images.

## Data Models

No schema or model changes. Response shapes:

| Route | Item shape |
|---|---|
| `GET /holdings` | `{ id, productId, quantity, unitCostCents, createdAt }` |
| `GET /listings` | `{ id, holdingId, productId, sellerId, askingPriceCents, status, createdAt }` |
| `GET /offers` | `{ id, listingId, buyerId, sellerId, offerPriceCents, unitCostCents, status, createdAt }` |
| error | `{ error, message }` |

The Sale_Card reads these fields from the accept response: `salePriceCents`, `unitCostCents`, `profitCents`, `feeCents`, `netToSellerCents`, `autoDeclinedOfferIds`. The buy result reads `unitCostCents` and `totalCostCents`. All money is integer cents.

## Error Handling

| Condition | Source | Result |
|---|---|---|
| Bad `status` or `role` | read routes | 400 `InvalidQueryError` |
| Missing identity on `/holdings` or `/offers` | `getRequestUserId` | 401 `MissingUserIdError` |
| Any existing API error | models, routes | Existing mapping, shown as `error: message` |
| Network failure | `fetch` rejects | `error: NetworkError: could not reach the server` style message in `#message` |
| Non-JSON response | `res.json()` rejects | Message naming the HTTP status |
| Bad dollar text | `parseDollarsToCents` returns null | Inline error, no request sent |
| Refresh failure | any GET | Message shown; sections keep their last rendered content |

## Testing Strategy

Property-based testing does not apply. The server routes are fixed SELECT-and-filter mappings that example tests cover fully. The browser formatter and parser are pure and would suit property tests, but the user excluded frontend unit tests and the code is an unbundled browser script with no module exports, so they are checked by the browser smoke test and by a source search for forbidden float calls. The Correctness Properties section is omitted for these reasons.

**HTTP tests** in `server/test/api.test.js`, using `node:test`, `node:assert/strict`, and `supertest`, with a fresh `getDb(':memory:')`, `seed(db)`, and `createApp(db)` per test:

1. `GET /holdings`: seller-1 buys 10 and a second buy makes another holding; buyer-1 buys 5; seller-1 sees only their own holdings ordered by `id`; a holding drained to quantity 0 (by listing and accepting units, or by direct SQL update in the test) is excluded; no identity gives 401 `MissingUserIdError`.
2. `GET /listings`: default returns open listings only; after an accepted sale the sold listing appears under `?status=sold` and not under the default; `?status=cancelled` returns an empty array; `?status=bogus` gives 400 `InvalidQueryError`; `sellerId` equals the holder; no identity needed.
3. `GET /offers`: with one pending, one declined, and one accepted offer, `role=seller` returns only the seller's pending offers with `unitCostCents`; `role=buyer` returns only the buyer's pending offers; another user gets an empty array; missing and invalid `role` give 400 `InvalidQueryError`; no identity gives 401; invalid `role` with no identity gives 400.
4. Static mount: `GET /` returns 200, a `text/html` content type, and a body containing `Ball-In Demo`.

**Smoke test** (a task, not committed): a Playwright script written to the OS temp directory and run through `npx`, with no change to `package.json`. It starts the server with `DB_PATH=:memory:` and `PORT=3999`, installs Chromium if missing, and clicks through eight steps (load, buy, list, offer, accept with fee, loss-case accept, zero-quantity error, decline), taking a screenshot into a temp folder outside the repo after each step. It records the exact rendered text it checked, pass or fail, and any browser console errors, then stops the server.
