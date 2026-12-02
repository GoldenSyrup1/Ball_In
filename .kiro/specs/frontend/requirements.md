# Requirements Document

## Introduction

The frontend feature adds a static demo UI for Ball-In, served by the existing Express App, plus three read-only GET routes the UI needs. The routes are `GET /holdings`, `GET /listings`, and `GET /offers` in `server/src/routes/api.js`. They are plain SELECTs with no business logic and return money as integer cents unchanged. The UI is vanilla HTML, CSS, and JavaScript in `server/public/` with no framework, no build step, and no external assets. It lets a demo user buy into inventory, list a unit, make offers, and accept or decline offers, and it shows the sale breakdown with the profit-contingent fee. The product id is the constant 1. Identity is a demo switcher built on the existing `X-User-Id` stub, not login. Model files, the database schema, and real authentication are out of scope. All money is integer cents; the UI never uses floating-point arithmetic for money.

## Glossary

- **Api_Router**: The Express Router returned by `createApiRouter(db)` in `server/src/routes/api.js`.
- **App**: The Express application returned by `createApp(db)` in `server/src/app.js`.
- **Error_Middleware**: The central Express error-handling middleware in `server/src/app.js`.
- **Error_Body**: The JSON object `{ error, message }` where `error` is the error class name.
- **User_Id**: The non-empty string returned by `getRequestUserId`.
- **Holding_Row**: A row in `inventory_holdings`.
- **Listing_Row**: A row in `listings`. A Listing_Row has no seller column; the seller is the `user_id` of the Holding_Row reached through `listings.holding_id`.
- **Offer_Row**: A row in `offers`.
- **Holding_Item**: The JSON object `{ id, productId, quantity, unitCostCents, createdAt }`.
- **Listing_Item**: The JSON object `{ id, holdingId, productId, sellerId, askingPriceCents, status, createdAt }`.
- **Offer_Item**: The JSON object `{ id, listingId, buyerId, sellerId, offerPriceCents, unitCostCents, status, createdAt }`, where `sellerId` is the `user_id` of the holding behind the listing and `unitCostCents` is the `unit_cost_cents` of that holding.
- **Frontend**: The static page made of `server/public/index.html`, `server/public/app.js`, and `server/public/style.css`.
- **Demo_User**: One of `seller-1`, `buyer-1`, or `buyer-2`, chosen in the User_Picker.
- **User_Picker**: The `<select>` element in the Frontend that holds the Demo_User choice.
- **Api_Helper**: The function `api(method, path, body)` in the Frontend that sends every HTTP request.
- **Message_Area**: The inline element with `role="alert"` in the Frontend that shows errors.
- **Cents_Formatter**: The function `formatCents(c)` in the Frontend that turns integer cents into a dollar string.
- **Dollar_Parser**: The function in the Frontend that turns a dollar string typed by the user into integer cents.
- **Sale_Card**: The Frontend section that shows the result of an accepted offer.
- **Refresh**: The Frontend action that refetches the data for the Pool, My holdings, Open listings, Offers on my listings, and My pending offers sections.
- **Smoke_Test**: The temporary Playwright script run once against a server on port 3999 with an in-memory database.

## Requirements

### Requirement 1: List the caller's holdings

**User Story:** As a seller, I want to see my inventory holdings, so that I can choose one to list for sale.

#### Acceptance Criteria

1. WHEN `GET /holdings` receives a User_Id, THE Api_Router SHALL respond with status 200 and an array of Holding_Items for the Holding_Rows whose `user_id` equals the User_Id and whose `quantity` is greater than 0, ordered by `id` ascending.
2. IF `GET /holdings` receives a request with a missing or empty identity, THEN THE Api_Router SHALL respond with status 401 and an Error_Body whose `error` is `MissingUserIdError`.
3. WHEN `GET /holdings` returns a Holding_Item, THE Api_Router SHALL return `unitCostCents` as the stored integer without conversion.

### Requirement 2: List listings by status

**User Story:** As a buyer, I want to see open listings, so that I can make offers on them.

#### Acceptance Criteria

1. WHEN `GET /listings` is called without a `status` query parameter, THE Api_Router SHALL respond with status 200 and an array of Listing_Items whose `status` is `open`, ordered by `id` ascending.
2. WHEN `GET /listings` is called with `status` equal to `open`, `sold`, or `cancelled`, THE Api_Router SHALL respond with status 200 and an array of Listing_Items whose `status` equals the given value, ordered by `id` ascending.
3. IF `GET /listings` is called with any other `status` value, THEN THE Api_Router SHALL respond with status 400 and an Error_Body whose `error` is `InvalidQueryError`.
4. WHEN `GET /listings` is called without an identity, THE Api_Router SHALL respond without requiring a User_Id.
5. WHEN `GET /listings` returns a Listing_Item, THE Api_Router SHALL set `sellerId` to the `user_id` of the Holding_Row behind the listing.

### Requirement 3: List pending offers by role

**User Story:** As a seller or a buyer, I want to see the pending offers that concern me, so that I can act on them or track them.

#### Acceptance Criteria

1. WHEN `GET /offers` is called with `role` equal to `seller` and a User_Id, THE Api_Router SHALL respond with status 200 and an array of Offer_Items for the pending Offer_Rows on listings whose holding `user_id` equals the User_Id, ordered by `id` ascending.
2. WHEN `GET /offers` is called with `role` equal to `buyer` and a User_Id, THE Api_Router SHALL respond with status 200 and an array of Offer_Items for the pending Offer_Rows whose `buyer_id` equals the User_Id, ordered by `id` ascending.
3. IF `GET /offers` is called with a missing `role` or a `role` other than `seller` or `buyer`, THEN THE Api_Router SHALL respond with status 400 and an Error_Body whose `error` is `InvalidQueryError`.
4. IF `GET /offers` receives a request with a missing or empty identity, THEN THE Api_Router SHALL respond with status 401 and an Error_Body whose `error` is `MissingUserIdError`.
5. WHEN `GET /offers` returns an Offer_Item, THE Api_Router SHALL return `unitCostCents` as the `unit_cost_cents` of the holding behind the listing, without conversion.
6. IF a request to `GET /offers` has both an invalid `role` and a missing identity, THEN THE Api_Router SHALL respond with `InvalidQueryError`.

### Requirement 4: Query error mapping

**User Story:** As an API client, I want invalid query parameters reported consistently, so that I can correct my request.

#### Acceptance Criteria

1. THE Api_Router module SHALL define an error class named `InvalidQueryError` whose `name` property equals `InvalidQueryError`.
2. WHEN the Error_Middleware receives an error whose `name` is `InvalidQueryError`, THE Error_Middleware SHALL respond with status 400 and an Error_Body of `{ error: err.name, message: err.message }`.
3. WHEN the three read routes handle a request, THE Api_Router SHALL return money values without computing, converting, or rounding them.

### Requirement 5: Static serving

**User Story:** As a demo user, I want the UI served from the same server as the API, so that I can open one URL.

#### Acceptance Criteria

1. WHEN `createApp(db)` is called, THE App SHALL mount `express.static` over the `server/public` directory before the Api_Router.
2. WHEN a client requests `GET /`, THE App SHALL respond with status 200 and the HTML of `server/public/index.html`.
3. THE Frontend SHALL load its script and stylesheet from the same origin as the page and SHALL reference no external CDN asset.

### Requirement 6: Demo user picker

**User Story:** As a demo user, I want to switch between a seller and two buyers, so that I can show the whole trade in one browser tab.

#### Acceptance Criteria

1. THE User_Picker SHALL offer exactly the options `seller-1`, `buyer-1`, and `buyer-2`.
2. THE Frontend SHALL show a label next to the User_Picker that states the control is a demo identity switcher and not a login.
3. WHEN the Frontend sends a request, THE Api_Helper SHALL send an `X-User-Id` header equal to the current User_Picker value.
4. WHEN the User_Picker value changes, THE Frontend SHALL run a Refresh and clear the Sale_Card.

### Requirement 7: Request helper and error display

**User Story:** As a demo user, I want every failure shown on the page, so that I understand what went wrong.

#### Acceptance Criteria

1. WHEN the Api_Helper sends a request with a body, THE Api_Helper SHALL send the body as JSON with the `Content-Type` header `application/json`.
2. WHEN a response status is 2xx, THE Api_Helper SHALL return the parsed JSON body.
3. IF a response status is not 2xx, THEN THE Api_Helper SHALL throw an error built from the `error` and `message` fields of the Error_Body.
4. IF a request fails because of a network error or a non-JSON response body, THEN THE Api_Helper SHALL throw an error with a message that describes the failure.
5. WHEN any action fails, THE Frontend SHALL display the text `error: message` in the Message_Area.
6. THE Message_Area SHALL carry the attribute `role="alert"`.
7. WHEN an action succeeds, THE Frontend SHALL clear the Message_Area.

### Requirement 8: Pool section

**User Story:** As a buyer, I want to see the current pool quantity, so that I can anticipate the bulk tier.

#### Acceptance Criteria

1. WHEN a Refresh runs, THE Frontend SHALL fetch `GET /products/1/pool` and display the `poolQuantity` value in the Pool section.

### Requirement 9: Buy into inventory

**User Story:** As a seller, I want to buy units into my inventory, so that I can resell them.

#### Acceptance Criteria

1. THE Frontend SHALL provide a quantity input and a buy button in the Buy into inventory section.
2. WHEN the user presses the buy button, THE Frontend SHALL send `POST /products/1/buy` with a JSON body `{ quantity }` where `quantity` is the integer value of the quantity input.
3. WHEN the buy request succeeds, THE Frontend SHALL display `unitCostCents` and `totalCostCents` from the response, formatted by the Cents_Formatter.
4. IF the quantity input does not hold digits only, THEN THE Frontend SHALL send the raw input as a string in `quantity` so that the server error is shown in the Message_Area.

### Requirement 10: My holdings section

**User Story:** As a seller, I want to see my holdings and list one unit, so that buyers can offer on it.

#### Acceptance Criteria

1. WHEN a Refresh runs, THE Frontend SHALL fetch `GET /holdings` and display each Holding_Item with its `quantity` and its `unitCostCents` formatted by the Cents_Formatter.
2. WHEN a Holding_Item is displayed, THE Frontend SHALL display a List this button for that Holding_Item.
3. WHEN the user presses a List this button, THE Frontend SHALL send `POST /holdings/:id/list` for that Holding_Item.

### Requirement 11: Open listings section

**User Story:** As a buyer, I want to see open listings and make an offer, so that I can acquire a unit.

#### Acceptance Criteria

1. WHEN a Refresh runs, THE Frontend SHALL fetch `GET /listings?status=open` and display each Listing_Item with its `sellerId` and its `askingPriceCents` formatted by the Cents_Formatter.
2. WHILE a Listing_Item has a `sellerId` different from the current User_Picker value, THE Frontend SHALL display a dollar offer-price input and a Make offer button for that Listing_Item.
3. WHILE a Listing_Item has a `sellerId` equal to the current User_Picker value, THE Frontend SHALL omit the offer-price input and the Make offer button for that Listing_Item.
4. WHEN the user presses a Make offer button, THE Frontend SHALL convert the offer-price input with the Dollar_Parser and send `POST /listings/:id/offers` with a JSON body `{ offerPriceCents }`.

### Requirement 12: Offers on my listings

**User Story:** As a seller, I want to see offers on my listings with their cost basis, so that I can accept or decline with full information.

#### Acceptance Criteria

1. WHEN a Refresh runs, THE Frontend SHALL fetch `GET /offers?role=seller` and display each Offer_Item with its `buyerId`, its `offerPriceCents`, and its `unitCostCents`, each formatted by the Cents_Formatter.
2. WHILE an Offer_Item has an `offerPriceCents` less than or equal to its `unitCostCents`, THE Frontend SHALL display a badge with the text `below cost` on that Offer_Item.
3. WHEN an Offer_Item is displayed, THE Frontend SHALL display an Accept button and a Decline button for that Offer_Item.
4. WHEN the user presses an Accept button, THE Frontend SHALL send `POST /offers/:id/accept` with no fee rate in the body.
5. WHEN the user presses a Decline button, THE Frontend SHALL send `POST /offers/:id/decline`.

### Requirement 13: My pending offers

**User Story:** As a buyer, I want to see my pending offers, so that I can track them.

#### Acceptance Criteria

1. WHEN a Refresh runs, THE Frontend SHALL fetch `GET /offers?role=buyer` and display each Offer_Item with its `listingId` and its `offerPriceCents` formatted by the Cents_Formatter.
2. THE Frontend SHALL display no action button on an Offer_Item in the My pending offers section.

### Requirement 14: Sale confirmation

**User Story:** As a seller, I want to see how an accepted sale settled, so that I understand the fee.

#### Acceptance Criteria

1. WHEN an accept request succeeds, THE Frontend SHALL display in the Sale_Card the `salePriceCents`, `unitCostCents`, `profitCents`, `feeCents`, and `netToSellerCents` from the response, each formatted by the Cents_Formatter.
2. WHEN an accept request succeeds, THE Frontend SHALL display in the Sale_Card the count of `autoDeclinedOfferIds`.
3. WHILE the `profitCents` of the displayed sale is less than 0, THE Frontend SHALL display the fee highlighted with the label `No fee: sold at a loss`.
4. WHILE the `profitCents` of the displayed sale equals 0, THE Frontend SHALL display the fee highlighted with the label `No fee: no profit`.
5. WHEN the `profitCents` of the displayed sale is less than or equal to 0, THE Frontend SHALL display the fee as `$0.00`.

### Requirement 15: Refresh after every action

**User Story:** As a demo user, I want the page to stay in sync with the server, so that I never act on stale data.

#### Acceptance Criteria

1. WHEN the page loads, THE Frontend SHALL run a Refresh.
2. WHEN a buy, list, offer, accept, or decline request completes, THE Frontend SHALL run a Refresh.
3. IF a buy, list, offer, accept, or decline request fails, THEN THE Frontend SHALL run a Refresh after displaying the error.
4. IF a Refresh request fails, THEN THE Frontend SHALL display the failure in the Message_Area.

### Requirement 16: Integer-only money handling

**User Story:** As a developer, I want money handled as integer cents in the browser, so that the UI never shows a rounding error.

#### Acceptance Criteria

1. WHEN the Cents_Formatter receives an integer `c`, THE Cents_Formatter SHALL return a string made of an optional leading `-`, the symbol `$`, the whole dollars, a period, and exactly two cent digits, computed with `Math.trunc`, `%`, and `padStart` only.
2. WHEN the Cents_Formatter receives a negative integer, THE Cents_Formatter SHALL return the formatted absolute value with a leading `-` before the `$`, so that -500 produces `-$5.00`.
3. WHEN the Dollar_Parser receives a string of digits with an optional period and one or two decimal digits, THE Dollar_Parser SHALL return the integer cents value computed from the digit characters without floating-point arithmetic, so that `20` produces 2000, `20.5` produces 2050, and `20.50` produces 2050.
4. IF the Dollar_Parser receives an empty string, a negative value, a value with more than 2 decimal digits, or any text that is not a plain dollar amount, THEN THE Frontend SHALL display an inline error in the Message_Area and SHALL send no request.
5. THE Frontend SHALL contain no use of `parseFloat`, `toFixed`, or multiplication by 100 or 0.01 on money values, and SHALL use division by 100 only inside the Cents_Formatter through `Math.trunc`.

### Requirement 17: Untrusted data rendering

**User Story:** As a developer, I want API data rendered safely, so that a hostile user id or message cannot inject markup.

#### Acceptance Criteria

1. WHEN the Frontend renders a value received from the API, THE Frontend SHALL write the value with `textContent` or with `createElement` and `appendChild`.
2. THE Frontend SHALL contain no assignment of API data to `innerHTML`, `outerHTML`, or `insertAdjacentHTML`.

### Requirement 18: Double-submit protection

**User Story:** As a demo user, I want buttons locked while a request runs, so that I cannot submit twice.

#### Acceptance Criteria

1. WHILE a request started by a button is in flight, THE Frontend SHALL disable that button.
2. WHEN the request started by a button settles, THE Frontend SHALL re-enable the button or replace it during the Refresh.

### Requirement 19: Verified behavior through automated tests

**User Story:** As a developer, I want HTTP-level tests for the new routes, so that their filtering and errors are verified.

#### Acceptance Criteria

1. THE test file `server/test/api.test.js` SHALL verify that `GET /holdings` returns only the caller's holdings with `quantity` greater than 0, ordered by `id`.
2. THE test file SHALL verify that `GET /listings` returns only open listings by default and filters by `sold` and `cancelled`.
3. THE test file SHALL verify that `GET /offers` returns only pending offers and separates the `seller` role from the `buyer` role, including `unitCostCents`.
4. THE test file SHALL verify that `GET /listings` with an invalid `status` and `GET /offers` with a missing or invalid `role` return 400 `InvalidQueryError`.
5. THE test file SHALL verify that `GET /holdings` and `GET /offers` without an identity return 401 `MissingUserIdError`.
6. THE test file SHALL verify that `GET /` returns status 200 and HTML containing the page title.

### Requirement 20: Verified behavior through a browser smoke test

**User Story:** As a developer, I want the full demo flow clicked through in a real browser, so that I know the UI works end to end.

#### Acceptance Criteria

1. WHEN the Smoke_Test runs, THE Smoke_Test SHALL start the server with `DB_PATH=:memory:` and `PORT=3999`, run the buy, list, offer, accept, loss-case, error, and decline flows in Chromium, and save a screenshot after each step.
2. THE Smoke_Test SHALL check the rendered text of each step and record the result as pass or fail.
3. THE Smoke_Test SHALL capture browser console errors and report them.
4. WHEN the Smoke_Test finishes, THE Smoke_Test SHALL stop the server.
5. THE Smoke_Test SHALL write its script and screenshots outside the repository and SHALL leave no Playwright dependency in `server/package.json`.
