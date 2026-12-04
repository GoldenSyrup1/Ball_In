# Ball-In

Ball-In is a synthetic-equity bulk-buying marketplace demo built for Kiroween 2026 in the Frankenstein category. Users buy into pooled inventory, resell a holding as a listing, and accept offers. The platform fee is computed only on profit, so a sale at a loss carries no fee.

## Live demo

https://ballin-production.up.railway.app

## Built with Kiro

- Specs (`.kiro/specs/`): accept-offer, api-routes, bulk-tier-pricing, buy-into-inventory, create-listing, db-schema-seed, fee-engine, frontend, offers, readme-docs
- Steering: `.kiro/steering/business-rules.md`
- Agent Hook: `.kiro/hooks/first-hook.json`, "First Hook", configured to run `npm --prefix server test` on save of `server/src/**/*.js` files.

## Tech stack

Node.js/Express, better-sqlite3, a vanilla JS/HTML/CSS frontend (no build step), and node:test with fast-check for property-based testing.

## Running locally

```
cd server
npm install
npm start
```

Then open http://localhost:3000.

## Running tests

```
cd server && npm test
```

## Architecture

An Express API sits over a SQLite database. The fee engine computes the platform fee only on profitable sales. Accept-offer runs its guards and writes inside one SQLite transaction, so the operation is atomic.

## Notes

- Deleting `server/ball-in.db` resets the demo to the seeded starting state.
- User identity is a demo stub: the frontend sets an `X-User-Id` header for the selected demo user, and there is no real authentication.
