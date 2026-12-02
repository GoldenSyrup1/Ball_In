# Requirements Document

## Introduction

The api-routes feature exposes the existing Ball-In model layer over HTTP using Express. It adds `server/src/config.js`, `server/src/routes/api.js`, and `server/src/app.js`. The routes are thin wrappers: they parse and validate request input, call the existing model functions, and map results and errors to HTTP responses. They add no business logic and never compute money. The feature also closes the caller identity check deferred from the offer model: `declineOffer` does not check who is declining, so the decline route verifies that the requester is the seller of the listing before calling it. Identity comes from a demo stub (`X-User-Id` header or body field), which is not real authentication. Model files, the database schema, any frontend, and real authentication are out of scope. All money is integer cents.

## Glossary

- **Api_Router**: The Express Router returned by `createApiRouter(db)` in `server/src/routes/api.js`.
- **App**: The Express application returned by `createApp(db)` in `server/src/app.js`.
- **Error_Middleware**: The central Express error-handling middleware mounted last on the App.
- **Config**: The module `server/src/config.js` exporting `FEE_RATE_PERCENT`, an integer set to 20.
- **Database**: The SQLite database handle (better-sqlite3) passed to `createApiRouter` and `createApp` as `db`.
- **Models**: The existing functions `buyIntoInventory`, `createListing`, `createOffer`, `declineOffer`, `acceptOffer`, and `getPoolQuantity`.
- **Identity_Helper**: The function `getRequestUserId(req)` that reads the caller identity for the demo stub.
- **User_Id**: The non-empty string returned by Identity_Helper.
- **Path_Id**: The `:id` segment of a request path.
- **Valid_Path_Id**: A Path_Id whose text is a base-10 string of digits that parses to a positive integer.
- **Error_Body**: The JSON object `{ error, message }` where `error` is the error class name and `message` is a description.
- **Seller**: The user identified by the `user_id` of the holding reached through `offers.listing_id`, `listings.holding_id`, and `inventory_holdings.user_id`.
- **Product_Row**: A row in the `products` table.
- **Pool_Response**: The JSON object `{ productId, poolQuantity }`.

## Requirements

### Requirement 1: Application factory and server startup

**User Story:** As a developer, I want an app factory and a start script, so that tests and the demo can run the same API.

#### Acceptance Criteria

1. THE App module SHALL export `createApp` as a CommonJS export.
2. WHEN `createApp(db)` is called, THE App SHALL parse JSON request bodies, mount the Api_Router at `/`, and mount the Error_Middleware after the Api_Router.
3. WHEN `server/src/app.js` is run directly, THE App module SHALL open the Database at the path in the `DB_PATH` environment variable, or `ball-in.db` when `DB_PATH` is unset, seed the Database, and listen on the port in the `PORT` environment variable, or 3000 when `PORT` is unset.
4. THE `server/package.json` SHALL define a `start` script equal to `node src/app.js`.
5. THE `server/package.json` SHALL list `express` as a dependency and `supertest` as a devDependency.
6. THE Config SHALL export `FEE_RATE_PERCENT` equal to 20.

### Requirement 2: Demo caller identity

**User Story:** As a demo user, I want to identify myself with a simple header, so that I can act as a buyer or a seller without real authentication.

#### Acceptance Criteria

1. WHEN a request carries an `X-User-Id` header, THE Identity_Helper SHALL return the header value as the User_Id.
2. WHEN a request carries no `X-User-Id` header and the JSON body contains a `userId` field, THE Identity_Helper SHALL return the `userId` value as the User_Id.
3. WHEN a request to `POST /holdings/:id/list` carries no `X-User-Id` header, no `userId` body field, and a `sellerUserId` body field, THE Identity_Helper SHALL return the `sellerUserId` value as the User_Id.
4. IF a route that requires identity receives a request whose resolved identity is missing, not a string, or an empty string, THEN THE Api_Router SHALL respond with status 401 and an Error_Body whose `error` is `MissingUserIdError`.
5. WHEN a request is received by `GET /products/:id/pool`, THE Api_Router SHALL respond without requiring a User_Id.
6. THE Identity_Helper SHALL carry a code comment stating that the identity stub is not real authentication.

### Requirement 3: Path id validation

**User Story:** As an API client, I want malformed ids rejected clearly, so that I can correct my request.

#### Acceptance Criteria

1. IF a Path_Id is not a Valid_Path_Id, THEN THE Api_Router SHALL respond with status 400 and an Error_Body whose `error` is `InvalidIdError`.
2. WHEN a Path_Id is a Valid_Path_Id, THE Api_Router SHALL pass the parsed integer to the Models.
3. IF a request has both an invalid Path_Id and a missing identity, THEN THE Api_Router SHALL respond with `InvalidIdError`.

### Requirement 4: Buy into inventory

**User Story:** As a buyer, I want to buy units of a product into my inventory, so that I can resell them later.

#### Acceptance Criteria

1. WHEN `POST /products/:id/buy` receives a Valid_Path_Id for an existing Product_Row, a User_Id, and a body `{ quantity }`, THE Api_Router SHALL call `buyIntoInventory(db, productId, userId, quantity)` and respond with status 201 and the returned holding.
2. IF the Path_Id is valid and no Product_Row exists for it, THEN THE Api_Router SHALL respond with status 404 and an Error_Body whose `error` is `ProductNotFoundError`.
3. WHEN `POST /products/:id/buy` is called with the `quantity` from the request body, THE Api_Router SHALL pass the `quantity` value to `buyIntoInventory` unchanged.
4. IF `buyIntoInventory` throws `InvalidQuantityError`, THEN THE Error_Middleware SHALL respond with status 400 and an Error_Body whose `error` is `InvalidQuantityError`.

### Requirement 5: Pool quantity

**User Story:** As a buyer, I want to see the current pool quantity, so that I can anticipate the bulk tier I will get.

#### Acceptance Criteria

1. WHEN `GET /products/:id/pool` receives a Valid_Path_Id for an existing Product_Row, THE Api_Router SHALL respond with status 200 and a Pool_Response whose `poolQuantity` equals the value returned by `getPoolQuantity(db, productId)`.
2. IF the Path_Id is valid and no Product_Row exists for it, THEN THE Api_Router SHALL respond with status 404 and an Error_Body whose `error` is `ProductNotFoundError`.

### Requirement 6: List a holding

**User Story:** As a holder, I want to list one unit of my holding for sale, so that other buyers can make offers.

#### Acceptance Criteria

1. WHEN `POST /holdings/:id/list` receives a Valid_Path_Id and a User_Id, THE Api_Router SHALL call `createListing(db, holdingId, userId)` and respond with status 201 and the returned listing.
2. IF `createListing` throws `HoldingNotFoundError`, THEN THE Error_Middleware SHALL respond with status 404 and an Error_Body whose `error` is `HoldingNotFoundError`.
3. IF `createListing` throws `HoldingOwnershipError`, THEN THE Error_Middleware SHALL respond with status 403 and an Error_Body whose `error` is `HoldingOwnershipError`.
4. IF `createListing` throws `HoldingExhaustedError`, THEN THE Error_Middleware SHALL respond with status 409 and an Error_Body whose `error` is `HoldingExhaustedError`.

### Requirement 7: Create an offer

**User Story:** As a buyer, I want to make an offer on an open listing, so that the seller can accept it.

#### Acceptance Criteria

1. WHEN `POST /listings/:id/offers` receives a Valid_Path_Id, a User_Id, and a body `{ offerPriceCents }`, THE Api_Router SHALL call `createOffer(db, listingId, userId, offerPriceCents)` and respond with status 201 and the returned offer.
2. WHEN `POST /listings/:id/offers` is called, THE Api_Router SHALL pass the `offerPriceCents` value from the request body to `createOffer` unchanged.
3. IF `createOffer` throws `InvalidOfferPriceError`, THEN THE Error_Middleware SHALL respond with status 400 and an Error_Body whose `error` is `InvalidOfferPriceError`.
4. IF `createOffer` throws `ListingNotFoundError`, THEN THE Error_Middleware SHALL respond with status 404 and an Error_Body whose `error` is `ListingNotFoundError`.
5. IF `createOffer` throws `ListingNotOpenError`, THEN THE Error_Middleware SHALL respond with status 409 and an Error_Body whose `error` is `ListingNotOpenError`.

### Requirement 8: Decline an offer with a seller check

**User Story:** As a seller, I want only me to be able to decline offers on my listing, so that other users cannot close my offers.

#### Acceptance Criteria

1. WHEN `POST /offers/:id/decline` receives a Valid_Path_Id and a User_Id, THE Api_Router SHALL look up the offer, its listing, and the holding behind the listing, and compare the User_Id with the holding `user_id` before calling `declineOffer`.
2. IF no offer exists for the Path_Id, THEN THE Api_Router SHALL respond with status 404 and an Error_Body whose `error` is `OfferNotFoundError`.
3. IF the offer exists and no listing exists for the offer `listing_id`, THEN THE Api_Router SHALL respond with status 404 and an Error_Body whose `error` is `ListingNotFoundError`.
4. IF the User_Id differs from the holding `user_id`, THEN THE Api_Router SHALL respond with status 403 and an Error_Body whose `error` is `ListingSellerMismatchError`, and SHALL leave the offer status `pending`.
5. IF the User_Id differs from the holding `user_id` and the User_Id equals the offer `buyer_id`, THEN THE Api_Router SHALL respond with status 403 and `ListingSellerMismatchError`.
6. WHEN the User_Id equals the holding `user_id`, THE Api_Router SHALL call `declineOffer(db, offerId)` and respond with status 200 and the returned offer.
7. WHEN the Seller declines a pending offer, THE Api_Router SHALL leave the listing status `open`.
8. IF `declineOffer` throws `OfferNotPendingError`, THEN THE Error_Middleware SHALL respond with status 409 and an Error_Body whose `error` is `OfferNotPendingError`.

### Requirement 9: Accept an offer

**User Story:** As a seller, I want to accept an offer on my listing, so that the sale settles with the platform fee.

#### Acceptance Criteria

1. WHEN `POST /offers/:id/accept` receives a Valid_Path_Id and a User_Id, THE Api_Router SHALL call `acceptOffer(db, offerId, userId, FEE_RATE_PERCENT)` with `FEE_RATE_PERCENT` read from the Config, and respond with status 200 and the returned sale.
2. WHEN `POST /offers/:id/accept` receives a request body containing a `feeRatePercent` field, THE Api_Router SHALL ignore the `feeRatePercent` field and use the Config value.
3. IF `acceptOffer` throws `OfferNotFoundError` or `ListingNotFoundError`, THEN THE Error_Middleware SHALL respond with status 404 and an Error_Body carrying the thrown error name.
4. IF `acceptOffer` throws `ListingSellerMismatchError`, THEN THE Error_Middleware SHALL respond with status 403 and an Error_Body whose `error` is `ListingSellerMismatchError`.
5. IF `acceptOffer` throws `OfferNotPendingError` or `ListingNotOpenError`, THEN THE Error_Middleware SHALL respond with status 409 and an Error_Body carrying the thrown error name.
6. WHEN the Api_Router handles any route, THE Api_Router SHALL pass money values to the Models and return money values from the Models without computing, converting, or rounding them.

### Requirement 10: Central error mapping

**User Story:** As an API client, I want consistent error responses, so that I can handle failures predictably.

#### Acceptance Criteria

1. WHEN the Error_Middleware receives an error whose `name` is `InvalidQuantityError`, `InvalidOfferPriceError`, or `InvalidIdError`, THE Error_Middleware SHALL respond with status 400 and an Error_Body of `{ error: err.name, message: err.message }`.
2. WHEN the Error_Middleware receives an error whose `name` is `MissingUserIdError`, THE Error_Middleware SHALL respond with status 401 and an Error_Body of `{ error: err.name, message: err.message }`.
3. WHEN the Error_Middleware receives an error whose `name` is `HoldingOwnershipError` or `ListingSellerMismatchError`, THE Error_Middleware SHALL respond with status 403 and an Error_Body of `{ error: err.name, message: err.message }`.
4. WHEN the Error_Middleware receives an error whose `name` is `HoldingNotFoundError`, `ListingNotFoundError`, `OfferNotFoundError`, or `ProductNotFoundError`, THE Error_Middleware SHALL respond with status 404 and an Error_Body of `{ error: err.name, message: err.message }`.
5. WHEN the Error_Middleware receives an error whose `name` is `HoldingExhaustedError`, `ListingNotOpenError`, or `OfferNotPendingError`, THE Error_Middleware SHALL respond with status 409 and an Error_Body of `{ error: err.name, message: err.message }`.
6. WHEN the Error_Middleware receives an error whose `name` is `InvalidFeeInputError`, THE Error_Middleware SHALL respond with status 500 and the body `{ error: 'InternalError', message: 'Internal server error' }`, because the fee rate comes from server configuration and an invalid rate is a server misconfiguration.
7. WHEN the Error_Middleware receives an error whose `name` is not listed in criteria 1 to 6, THE Error_Middleware SHALL respond with status 500 and the body `{ error: 'InternalError', message: 'Internal server error' }`.
8. WHEN the Error_Middleware responds with status 500, THE Error_Middleware SHALL omit the original error message, stack, and name from the response body.
9. IF a request body is malformed JSON, THEN THE Error_Middleware SHALL respond with status 400 and an Error_Body whose `error` is `InvalidJsonError`.

### Requirement 11: Verified behavior through automated tests

**User Story:** As a developer, I want an HTTP-level test suite, so that the routes are verified end to end.

#### Acceptance Criteria

1. THE test file `server/test/api.test.js` SHALL create a fresh in-memory Database, seed it, and create a fresh App for each test.
2. WHEN a buyer, a seller, and a sale complete through the routes, THE test file SHALL verify that the pool quantity, the sale amounts, the `sales` row count, the offer status, and the listing status match the business rules.
3. THE test file SHALL verify each status mapping in Requirement 10, including the non-leaking 500 response produced by an App over a closed Database.
