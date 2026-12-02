'use strict';

const express = require('express');
const { FEE_RATE_PERCENT } = require('../config');
const { getPoolQuantity } = require('../models/product');
const { buyIntoInventory } = require('../models/inventory');
const { createListing } = require('../models/listing');
const {
  createOffer,
  declineOffer,
  OfferNotFoundError,
  ListingNotFoundError,
} = require('../models/offer');
const { acceptOffer, ListingSellerMismatchError } = require('../models/sale');

// Route-level errors. The error middleware maps them by err.name.
class InvalidIdError extends Error {
  constructor(msg) { super(msg); this.name = 'InvalidIdError'; }
}
class MissingUserIdError extends Error {
  constructor(msg) { super(msg); this.name = 'MissingUserIdError'; }
}
class ProductNotFoundError extends Error {
  constructor(msg) { super(msg); this.name = 'ProductNotFoundError'; }
}

// DEMO ONLY: this is an identity stub, NOT real authentication. Any caller can
// claim any user id by sending a header or body field. It must be replaced by
// real authentication before any real use.
// Order: X-User-Id header, then body.userId, then any extra body fields
// (the list route passes 'sellerUserId'). Express 5 leaves req.body undefined
// when there is no JSON body, so it is guarded.
function getRequestUserId(req, extraBodyFields = []) {
  const body = req.body || {};
  const candidates = [
    req.get('X-User-Id'),
    body.userId,
    ...extraBodyFields.map((f) => body[f]),
  ];
  const found = candidates.find((v) => v !== undefined && v !== null);
  if (typeof found !== 'string' || found.trim() === '') {
    throw new MissingUserIdError(
      'A non-empty user id is required (X-User-Id header or body userId)'
    );
  }
  return found;
}

class InvalidQueryError extends Error {
  constructor(msg) { super(msg); this.name = 'InvalidQueryError'; }
}

const LISTING_STATUSES = ['open', 'sold', 'cancelled'];

function parsePathId(raw) {
  if (typeof raw !== 'string' || !/^[0-9]+$/.test(raw)) {
    throw new InvalidIdError(`Invalid id: ${raw}`);
  }
  const n = Number(raw);
  if (!Number.isSafeInteger(n) || n < 1) {
    throw new InvalidIdError(`Invalid id: ${raw}`);
  }
  return n;
}

function createApiRouter(db) {
  const router = express.Router();

  function requireProduct(productId) {
    const row = db.prepare('SELECT id FROM products WHERE id = ?').get(productId);
    if (!row) throw new ProductNotFoundError(`Product ${productId} not found`);
  }

  router.get('/products/:id/pool', (req, res) => {
    const productId = parsePathId(req.params.id);
    requireProduct(productId);
    res.status(200).json({ productId, poolQuantity: getPoolQuantity(db, productId) });
  });

  router.post('/products/:id/buy', (req, res) => {
    const productId = parsePathId(req.params.id);
    const userId = getRequestUserId(req);
    requireProduct(productId);
    const holding = buyIntoInventory(db, productId, userId, (req.body || {}).quantity);
    res.status(201).json(holding);
  });

  router.post('/holdings/:id/list', (req, res) => {
    const holdingId = parsePathId(req.params.id);
    const userId = getRequestUserId(req, ['sellerUserId']);
    res.status(201).json(createListing(db, holdingId, userId));
  });

  router.post('/listings/:id/offers', (req, res) => {
    const listingId = parsePathId(req.params.id);
    const userId = getRequestUserId(req);
    const offer = createOffer(db, listingId, userId, (req.body || {}).offerPriceCents);
    res.status(201).json(offer);
  });

  router.post('/offers/:id/decline', (req, res) => {
    const offerId = parsePathId(req.params.id);
    const userId = getRequestUserId(req);

    // declineOffer does not check who is declining. This seller check closes
    // the caller-identity gap deferred from Task 5 (offer model).
    const row = db.prepare(
      `SELECT o.id AS offer_id, l.id AS listing_id, h.user_id AS seller_id
       FROM offers o
       LEFT JOIN listings l ON l.id = o.listing_id
       LEFT JOIN inventory_holdings h ON h.id = l.holding_id
       WHERE o.id = ?`
    ).get(offerId);
    if (!row) throw new OfferNotFoundError(`Offer ${offerId} not found`);
    if (row.listing_id === null || row.listing_id === undefined) {
      throw new ListingNotFoundError(`Listing for offer ${offerId} not found`);
    }
    if (row.seller_id !== userId) {
      throw new ListingSellerMismatchError(
        `User ${userId} is not the seller of the listing for offer ${offerId}`
      );
    }
    res.status(200).json(declineOffer(db, offerId));
  });

  router.post('/offers/:id/accept', (req, res) => {
    const offerId = parsePathId(req.params.id);
    const userId = getRequestUserId(req);
    // Any feeRatePercent in the body is ignored; the rate comes from config.
    res.status(200).json(acceptOffer(db, offerId, userId, FEE_RATE_PERCENT));
  });

  router.get('/holdings', (req, res) => {
    const userId = getRequestUserId(req);
    const rows = db.prepare(
      `SELECT id, product_id, quantity, unit_cost_cents, created_at
       FROM inventory_holdings
       WHERE user_id = ? AND quantity > 0
       ORDER BY id ASC`
    ).all(userId);
    res.status(200).json(rows.map((r) => ({
      id: r.id,
      productId: r.product_id,
      quantity: r.quantity,
      unitCostCents: r.unit_cost_cents,
      createdAt: r.created_at,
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
    res.status(200).json(rows.map((r) => ({
      id: r.id,
      holdingId: r.holding_id,
      productId: r.product_id,
      sellerId: r.seller_id,
      askingPriceCents: r.asking_price_cents,
      status: r.status,
      createdAt: r.created_at,
    })));
  });

  router.get('/offers', (req, res) => {
    const role = req.query.role;
    if (role !== 'seller' && role !== 'buyer') {
      throw new InvalidQueryError('role must be "seller" or "buyer"');
    }
    const userId = getRequestUserId(req);
    // Chosen from two constants, never from request data.
    const column = role === 'seller' ? 'h.user_id' : 'o.buyer_id';
    const rows = db.prepare(
      `SELECT o.id, o.listing_id, o.buyer_id, h.user_id AS seller_id,
              o.offer_price_cents, h.unit_cost_cents, o.status, o.created_at
       FROM offers o
       JOIN listings l ON l.id = o.listing_id
       JOIN inventory_holdings h ON h.id = l.holding_id
       WHERE o.status = 'pending' AND ${column} = ?
       ORDER BY o.id ASC`
    ).all(userId);
    res.status(200).json(rows.map((r) => ({
      id: r.id,
      listingId: r.listing_id,
      buyerId: r.buyer_id,
      sellerId: r.seller_id,
      offerPriceCents: r.offer_price_cents,
      status: r.status,
      createdAt: r.created_at,
      unitCostCents: r.unit_cost_cents,
    })));
  });

  return router;
}

module.exports = {
  createApiRouter,
  getRequestUserId,
  parsePathId,
  InvalidIdError,
  InvalidQueryError,
  MissingUserIdError,
  ProductNotFoundError,
};
