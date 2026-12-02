# Requirements Document

## Introduction

The accept-offer feature lets a seller accept a pending offer on their open listing. Acceptance settles the sale: the platform fee is computed with the fee engine, a `sales` row is recorded, the accepted offer becomes `accepted`, the listing becomes `sold`, and every other pending offer on the listing is auto-declined. The whole operation is atomic. The feature is implemented in `server/src/models/sale.js` and covers `acceptOffer` only. HTTP routes and schema changes are out of scope. All money is integer cents.

## Glossary

- **Sale_Module**: The CommonJS module `server/src/models/sale.js` that exports `acceptOffer`, `ListingSellerMismatchError`, and re-exports `OfferNotFoundError`, `OfferNotPendingError`, `ListingNotFoundError`, and `ListingNotOpenError` from `./offer.js`.
- **Database**: The SQLite database handle (better-sqlite3) passed to Sale_Module functions as `db`.
- **Fee_Engine**: The `computeFee` function in `server/src/services/feeEngine.js`.
- **Fee_Rate**: The `feeRatePercent` argument supplied by the caller, an integer from 0 to 100.
- **Holding**: A row in the `inventory_holdings` table, reached from a Listing through `listings.holding_id`.
- **Seller**: The user identified by the `user_id` of the Holding behind a Listing.
- **Listing**: A row in the `listings` table with status `open`, `sold`, or `cancelled`.
- **Open_Listing**: A Listing whose status is `open`.
- **Offer**: A row in the `offers` table with status `pending`, `accepted`, or `declined`.
- **Pending_Offer**: An Offer whose status is `pending`.
- **Sibling_Offer**: A Pending_Offer on the same Listing as the accepted Offer, other than the accepted Offer.
- **Unit_Cost**: The `unit_cost_cents` of the Holding behind a Listing.
- **Sale_Row**: A row in the `sales` table with status `fulfilled`.
- **Sale_Record**: The object `{ id, offerId, listingId, holdingId, productId, buyerId, sellerId, quantity, salePriceCents, unitCostCents, profitCents, feeCents, netToSellerCents, status, createdAt, autoDeclinedOfferIds }` returned by `acceptOffer`.

## Requirements

### Requirement 1: Accept a pending offer

**User Story:** As a seller, I want to accept a pending offer on my open listing, so that the unit is sold at the offered price.

#### Acceptance Criteria

1. WHEN `acceptOffer` is called by the Seller for a Pending_Offer on an Open_Listing, THE Sale_Module SHALL insert one Sale_Row with `sale_price_cents` equal to the Offer `offer_price_cents`, `unit_cost_cents` equal to the Unit_Cost, status `fulfilled`, and an ISO 8601 `created_at` timestamp.
2. WHEN `acceptOffer` inserts a Sale_Row, THE Sale_Module SHALL set the accepted Offer status to `accepted`.
3. WHEN `acceptOffer` inserts a Sale_Row, THE Sale_Module SHALL set the Listing status to `sold`.
4. WHEN `acceptOffer` succeeds, THE Sale_Module SHALL return a Sale_Record whose `id` is a Number and whose `status` is `fulfilled`.
5. WHEN `acceptOffer` succeeds, THE Sale_Module SHALL return `buyerId` equal to the Offer `buyer_id`, `sellerId` equal to the Holding `user_id`, `productId` equal to the Holding `product_id`, `holdingId` equal to the Listing `holding_id`, and `quantity` equal to 1.
6. THE Sale_Module SHALL derive `buyerId`, `sellerId`, `productId`, and `quantity` from existing columns without adding columns to the `sales` table.

### Requirement 2: Compute the profit-contingent fee

**User Story:** As a platform operator, I want the fee computed by the fee engine, so that sales follow the profit-contingent fee rule.

#### Acceptance Criteria

1. WHEN `acceptOffer` settles a sale, THE Sale_Module SHALL call Fee_Engine with `salePriceCents` equal to the Offer `offer_price_cents`, `unitCostCents` equal to the Unit_Cost, and `feeRatePercent` equal to the Fee_Rate supplied by the caller.
2. WHEN `acceptOffer` settles a sale, THE Sale_Module SHALL store and return `profitCents`, `feeCents`, and `netToSellerCents` equal to the values returned by Fee_Engine for the same inputs.
3. WHEN the Offer `offer_price_cents` is less than or equal to the Unit_Cost, THE Sale_Module SHALL settle the sale with `feeCents` equal to 0.
4. WHEN `acceptOffer` settles a sale, THE Sale_Module SHALL return `netToSellerCents` plus `feeCents` equal to `salePriceCents`.
5. IF Fee_Engine throws `InvalidFeeInputError`, THEN THE Sale_Module SHALL propagate the same error unchanged from `acceptOffer`.

### Requirement 3: Auto-decline sibling offers

**User Story:** As a buyer, I want my competing offer closed when the seller accepts another one, so that I know the listing is no longer available.

#### Acceptance Criteria

1. WHEN `acceptOffer` settles a sale, THE Sale_Module SHALL set the status of every Sibling_Offer to `declined`.
2. WHEN `acceptOffer` settles a sale, THE Sale_Module SHALL return `autoDeclinedOfferIds` containing the ids of exactly the Sibling_Offers in ascending order.
3. WHEN `acceptOffer` settles a sale, THE Sale_Module SHALL leave Offers with status `declined` before the call unchanged and absent from `autoDeclinedOfferIds`.
4. WHEN `acceptOffer` settles a sale, THE Sale_Module SHALL leave every Offer on other Listings unchanged and leave every other Listing unchanged.

### Requirement 4: Reject invalid accept attempts

**User Story:** As a seller, I want clear errors when an offer cannot be accepted, so that I cannot sell the same unit twice or sell someone else's listing.

#### Acceptance Criteria

1. IF no Offer exists for the given `offerId`, THEN THE Sale_Module SHALL throw `OfferNotFoundError` from `acceptOffer`.
2. IF the Offer status is not `pending`, THEN THE Sale_Module SHALL throw `OfferNotPendingError` from `acceptOffer`.
3. IF no Listing exists for the Offer `listing_id`, THEN THE Sale_Module SHALL throw `ListingNotFoundError` from `acceptOffer`.
4. IF the Holding `user_id` differs from the supplied `sellerUserId`, THEN THE Sale_Module SHALL throw `ListingSellerMismatchError` from `acceptOffer`.
5. IF the Listing status is not `open`, THEN THE Sale_Module SHALL throw `ListingNotOpenError` from `acceptOffer`.
6. WHEN `acceptOffer` is called a second time for an already accepted Offer, THE Sale_Module SHALL throw `OfferNotPendingError` and leave the number of Sale_Rows unchanged.
7. WHEN `acceptOffer` is called for an Offer that was declined, THE Sale_Module SHALL throw `OfferNotPendingError`, insert no Sale_Row, and leave the Listing status unchanged.
8. IF `acceptOffer` throws `ListingSellerMismatchError` or `ListingNotOpenError`, THEN THE Sale_Module SHALL leave the Offer status, the Listing status, and the number of Sale_Rows unchanged.

### Requirement 5: Atomic settlement

**User Story:** As a platform operator, I want acceptance to be all-or-nothing, so that a failure never leaves a half-settled sale.

#### Acceptance Criteria

1. THE Sale_Module SHALL perform every lookup, guard, and write in `acceptOffer` within one Database transaction.
2. IF `acceptOffer` throws `InvalidFeeInputError`, THEN THE Sale_Module SHALL leave the number of Sale_Rows, the Offer status, the Listing status, and the Sibling_Offer statuses unchanged.
3. IF a Database write in `acceptOffer` fails after the Sale_Row insert, THEN THE Sale_Module SHALL roll back the Sale_Row, the Offer status change, the Listing status change, and the Sibling_Offer status changes.

### Requirement 6: Module exports and named errors

**User Story:** As a developer, I want named error classes and a single entry point, so that callers can distinguish failure causes.

#### Acceptance Criteria

1. THE Sale_Module SHALL export `acceptOffer` as a CommonJS export.
2. THE Sale_Module SHALL define `ListingSellerMismatchError` as a subclass of `Error` whose `name` property equals `ListingSellerMismatchError`.
3. THE Sale_Module SHALL re-export `OfferNotFoundError`, `OfferNotPendingError`, `ListingNotFoundError`, and `ListingNotOpenError` as the same classes exported by `./offer.js`.
4. THE Sale_Module SHALL leave the Database schema unchanged.
