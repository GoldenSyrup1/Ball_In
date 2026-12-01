# Requirements Document

## Introduction

The offers feature lets a buyer make a price offer on an open listing and lets a seller decline a pending offer. Declining is opt-in: a declined offer does not close the listing, so the listing keeps receiving offers. The feature is implemented in `server/src/models/offer.js` and covers `createOffer` and `declineOffer` only. Accepting offers, the fee engine, and sales are out of scope and belong to later tasks. All money is integer cents.

## Glossary

- **Offer_Module**: The CommonJS module `server/src/models/offer.js` that exports `createOffer`, `declineOffer`, and the named error classes.
- **Database**: The SQLite database handle (better-sqlite3) passed to Offer_Module functions as `db`.
- **Listing**: A row in the `listings` table with status `open`, `sold`, or `cancelled`.
- **Open_Listing**: A Listing whose status is `open`.
- **Offer**: A row in the `offers` table with status `pending`, `accepted`, or `declined`.
- **Pending_Offer**: An Offer whose status is `pending`.
- **Offer_Price**: The `offerPriceCents` value, an integer number of cents.
- **Valid_Offer_Price**: An Offer_Price for which `Number.isInteger(offerPriceCents) && offerPriceCents >= 1` is true.
- **Offer_Record**: The object `{ id, listingId, buyerId, offerPriceCents, status, createdAt }` returned by Offer_Module functions.
- **Unit_Cost**: The `unit_cost_cents` of the holding behind a Listing.

## Requirements

### Requirement 1: Create an offer on an open listing

**User Story:** As a buyer, I want to make a price offer on an open listing, so that I can try to buy a unit at a price I choose.

#### Acceptance Criteria

1. WHEN `createOffer` is called with a Valid_Offer_Price and the Listing exists and is an Open_Listing, THE Offer_Module SHALL insert one Offer with status `pending`, the given buyer, the given Offer_Price, and an ISO 8601 `created_at` timestamp.
2. WHEN `createOffer` inserts an Offer, THE Offer_Module SHALL return an Offer_Record with `status` equal to `pending`.
3. THE Offer_Module SHALL perform the listing lookup and the offer insert in `createOffer` within one Database transaction.
4. WHEN `createOffer` is called for an Open_Listing that already has Pending_Offers, THE Offer_Module SHALL insert the new Offer and leave the existing Offers unchanged.
5. WHEN `createOffer` is called with an Offer_Price lower than the Unit_Cost, THE Offer_Module SHALL insert the Offer with status `pending`.

### Requirement 2: Validate the offer price

**User Story:** As a platform operator, I want offer prices validated as integer cents, so that money never appears as a float or a non-number.

#### Acceptance Criteria

1. IF `offerPriceCents` is not a Valid_Offer_Price, THEN THE Offer_Module SHALL throw `InvalidOfferPriceError` from `createOffer`.
2. IF `offerPriceCents` is not a Valid_Offer_Price, THEN THE Offer_Module SHALL throw `InvalidOfferPriceError` before any Database access.
3. IF `offerPriceCents` is not a Valid_Offer_Price, THEN THE Offer_Module SHALL leave the number of rows in the `offers` table unchanged.
4. THE Offer_Module SHALL treat 0, negative integers, non-integer numbers, numeric strings, `null`, and `NaN` as not Valid_Offer_Price.
5. WHEN `createOffer` is called with a Valid_Offer_Price, THE Offer_Module SHALL store `offer_price_cents` equal to the input value and return `offerPriceCents` equal to the input value.

### Requirement 3: Reject offers on unavailable listings

**User Story:** As a buyer, I want a clear error when a listing is missing or no longer open, so that I know my offer was not placed.

#### Acceptance Criteria

1. IF no Listing exists for the given `listingId`, THEN THE Offer_Module SHALL throw `ListingNotFoundError` from `createOffer`.
2. IF the Listing status is not `open`, THEN THE Offer_Module SHALL throw `ListingNotOpenError` from `createOffer`.
3. IF `createOffer` throws `ListingNotFoundError` or `ListingNotOpenError`, THEN THE Offer_Module SHALL leave the number of rows in the `offers` table unchanged.

### Requirement 4: Decline a pending offer

**User Story:** As a seller, I want to decline an offer without closing my listing, so that other buyers can still make offers.

#### Acceptance Criteria

1. WHEN `declineOffer` is called for a Pending_Offer, THE Offer_Module SHALL set the Offer status to `declined`.
2. WHEN `declineOffer` updates an Offer, THE Offer_Module SHALL return an Offer_Record with `status` equal to `declined` and the other fields equal to the stored Offer values.
3. WHEN `declineOffer` declines an Offer, THE Offer_Module SHALL leave the status of the related Listing unchanged.
4. WHEN `declineOffer` declines an Offer on an Open_Listing, THE Offer_Module SHALL allow `createOffer` to insert a new Offer on that Listing afterwards.
5. WHEN `declineOffer` declines an Offer, THE Offer_Module SHALL leave every other Offer on the same Listing unchanged.
6. THE Offer_Module SHALL perform the offer lookup, status check, and update in `declineOffer` within one Database transaction.

### Requirement 5: Reject invalid decline attempts

**User Story:** As a seller, I want a clear error when an offer cannot be declined, so that accepted or already declined offers are never altered.

#### Acceptance Criteria

1. IF no Offer exists for the given `offerId`, THEN THE Offer_Module SHALL throw `OfferNotFoundError` from `declineOffer`.
2. IF the Offer status is not `pending`, THEN THE Offer_Module SHALL throw `OfferNotPendingError` from `declineOffer`.
3. IF `declineOffer` throws `OfferNotPendingError`, THEN THE Offer_Module SHALL leave the Offer status unchanged.

### Requirement 6: Named errors

**User Story:** As a developer, I want named error classes, so that callers can distinguish failure causes.

#### Acceptance Criteria

1. THE Offer_Module SHALL export the classes `InvalidOfferPriceError`, `ListingNotFoundError`, `ListingNotOpenError`, `OfferNotFoundError`, and `OfferNotPendingError`.
2. THE Offer_Module SHALL define each exported error class as a subclass of `Error` whose `name` property equals the class name.
3. THE Offer_Module SHALL export `createOffer` and `declineOffer` as CommonJS exports.
