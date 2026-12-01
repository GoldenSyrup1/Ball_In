'use strict';

const { computeFee } = require('../services/feeEngine');
const {
  OfferNotFoundError,
  OfferNotPendingError,
  ListingNotFoundError,
  ListingNotOpenError,
} = require('./offer');

class ListingSellerMismatchError extends Error {
  constructor(msg) { super(msg); this.name = 'ListingSellerMismatchError'; }
}

function acceptOffer(db, offerId, sellerUserId, feeRatePercent) {
  return db.transaction(() => {
    const offer = db.prepare('SELECT * FROM offers WHERE id = ?').get(offerId);
    if (!offer) {
      throw new OfferNotFoundError(`Offer ${offerId} not found`);
    }
    if (offer.status !== 'pending') {
      throw new OfferNotPendingError(`Offer ${offerId} is not pending`);
    }

    const listing = db.prepare('SELECT * FROM listings WHERE id = ?').get(offer.listing_id);
    if (!listing) {
      throw new ListingNotFoundError(`Listing ${offer.listing_id} not found`);
    }
    const holding = db.prepare(
      'SELECT * FROM inventory_holdings WHERE id = ?'
    ).get(listing.holding_id);
    if (holding.user_id !== sellerUserId) {
      throw new ListingSellerMismatchError(
        `User ${sellerUserId} does not own listing ${listing.id}`
      );
    }
    if (listing.status !== 'open') {
      throw new ListingNotOpenError(`Listing ${listing.id} is not open`);
    }

    // InvalidFeeInputError propagates unchanged and rolls the transaction back.
    const fee = computeFee({
      salePriceCents: offer.offer_price_cents,
      unitCostCents: holding.unit_cost_cents,
      feeRatePercent,
    });

    const createdAt = new Date().toISOString();
    const result = db.prepare(
      `INSERT INTO sales (offer_id, sale_price_cents, unit_cost_cents, profit_cents,
                          fee_cents, net_to_seller_cents, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'fulfilled', ?)`
    ).run(
      offer.id,
      offer.offer_price_cents,
      holding.unit_cost_cents,
      fee.profitCents,
      fee.feeCents,
      fee.netToSellerCents,
      createdAt
    );

    db.prepare("UPDATE offers SET status = 'accepted' WHERE id = ?").run(offer.id);
    db.prepare("UPDATE listings SET status = 'sold' WHERE id = ?").run(listing.id);

    // Select sibling ids before updating so only offers pending right now are reported.
    const autoDeclinedOfferIds = db.prepare(
      "SELECT id FROM offers WHERE listing_id = ? AND status = 'pending' AND id != ? ORDER BY id ASC"
    ).all(listing.id, offer.id).map((r) => Number(r.id));
    db.prepare(
      "UPDATE offers SET status = 'declined' WHERE listing_id = ? AND status = 'pending' AND id != ?"
    ).run(listing.id, offer.id);

    return {
      id: Number(result.lastInsertRowid),
      offerId: Number(offer.id),
      listingId: Number(listing.id),
      holdingId: Number(holding.id),
      productId: Number(holding.product_id),
      buyerId: offer.buyer_id,
      sellerId: holding.user_id,
      quantity: 1,
      salePriceCents: offer.offer_price_cents,
      unitCostCents: holding.unit_cost_cents,
      profitCents: fee.profitCents,
      feeCents: fee.feeCents,
      netToSellerCents: fee.netToSellerCents,
      status: 'fulfilled',
      createdAt,
      autoDeclinedOfferIds,
    };
  })();
}

module.exports = {
  acceptOffer,
  ListingSellerMismatchError,
  OfferNotFoundError,
  OfferNotPendingError,
  ListingNotFoundError,
  ListingNotOpenError,
};
