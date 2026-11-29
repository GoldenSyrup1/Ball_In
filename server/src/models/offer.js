'use strict';

class InvalidOfferPriceError extends Error {
  constructor(msg) { super(msg); this.name = 'InvalidOfferPriceError'; }
}
class ListingNotFoundError extends Error {
  constructor(msg) { super(msg); this.name = 'ListingNotFoundError'; }
}
class ListingNotOpenError extends Error {
  constructor(msg) { super(msg); this.name = 'ListingNotOpenError'; }
}
class OfferNotFoundError extends Error {
  constructor(msg) { super(msg); this.name = 'OfferNotFoundError'; }
}
class OfferNotPendingError extends Error {
  constructor(msg) { super(msg); this.name = 'OfferNotPendingError'; }
}

function createOffer(db, listingId, buyerUserId, offerPriceCents) {
  if (!Number.isInteger(offerPriceCents) || offerPriceCents < 1) {
    throw new InvalidOfferPriceError(
      `Offer price must be an integer number of cents >= 1, got ${offerPriceCents}`
    );
  }

  return db.transaction(() => {
    const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(listingId);

    if (!listing) {
      throw new ListingNotFoundError(`Listing ${listingId} not found`);
    }
    if (listing.status !== 'open') {
      throw new ListingNotOpenError(`Listing ${listingId} is not open`);
    }

    const createdAt = new Date().toISOString();
    const result = db.prepare(
      `INSERT INTO offers (listing_id, buyer_id, offer_price_cents, status, created_at)
       VALUES (?, ?, ?, 'pending', ?)`
    ).run(listingId, buyerUserId, offerPriceCents, createdAt);

    return {
      id: Number(result.lastInsertRowid),
      listingId,
      buyerId: buyerUserId,
      offerPriceCents,
      status: 'pending',
      createdAt,
    };
  })();
}

function declineOffer(db, offerId) {
  return db.transaction(() => {
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(offerId);

    if (!offer) {
      throw new OfferNotFoundError(`Offer ${offerId} not found`);
    }
    if (offer.status !== 'pending') {
      throw new OfferNotPendingError(`Offer ${offerId} is not pending`);
    }

    db.prepare("UPDATE offers SET status = 'declined' WHERE id = ?").run(offerId);

    // Deliberate: the listings table is not touched here. The parent listing
    // stays 'open' so it can keep receiving offers after a decline.

    return {
      id: offer.id,
      listingId: offer.listing_id,
      buyerId: offer.buyer_id,
      offerPriceCents: offer.offer_price_cents,
      status: 'declined',
      createdAt: offer.created_at,
    };
  })();
}

module.exports = {
  createOffer,
  declineOffer,
  InvalidOfferPriceError,
  ListingNotFoundError,
  ListingNotOpenError,
  OfferNotFoundError,
  OfferNotPendingError,
};
