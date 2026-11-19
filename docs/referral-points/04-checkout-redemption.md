# Phase 6: checkout redemption (backend)

Status: **implemented and unit-tested (backend).** The mini-app screens that
use it (points slider at checkout, delivery code for points-only orders) were
added in Phase 7: see [05-admin-and-earn.md](05-admin-and-earn.md). Decisions D1–D4 of the [impact analysis](03-checkout-impact-analysis.md)
were approved as recommended.

## What the customer gets

At checkout the customer chooses how many points to use. The points value
comes off **last**, after merchant and bank discounts, on Direct Payment and
BNPL alike. What is left is paid (Direct) or financed (BNPL). When the points
cover everything, the order is paid with points only and the customer confirms
delivery with the code sent to their phone.

Example (10 points = 1 ETB): a 2,000 ETB basket with 5,000 points →
500 ETB off, 1,500 ETB to pay. Lines of 1,500 and 500 ETB get 375 and 125 ETB
off (3,750 and 1,250 points).

## Rules enforced on the server

| Rule | Where |
|---|---|
| Points are whole numbers; value = floor(points × rate), never more than the order | `points/domain/redemption.ts` |
| At most `maxRedemptionPercent` of the order; at least `minRedemptionPoints` | same |
| BNPL keeps at least 1 ETB **and the loan product's minimum loan** to finance (D3) | same (`minFinancedCents`) |
| Refused when redemption is off (default until an approved setting turns it on) | same |
| The plan is checked when the order is priced and **again** when the points are reserved inside the order's transaction (wallet row locked); if the wallet or the approved rate changed in between, the order is refused and nothing is kept | `RedemptionService.reserve` |
| One redemption per order and per `requestId`; a retried checkout returns the first order | unique indexes + `POST /bnpl/orders` |
| The discount is spread over the lines by largest remainder, so lines add up to the cent | `marketplace/domain/points-discount.ts` |

## API changes (all optional; without them nothing changes)

### `POST /api/v1/bnpl/quote`

Request adds `paymentType` (`DIRECT`/`BNPL`, default `DIRECT`), `productId`
(BNPL: its minimum loan limits the points) and `redeemPoints`.

Response adds:

| Field | Meaning |
|---|---|
| `totalBeforePoints` | after merchant and bank discounts |
| `pointsDiscount` | what the points take off (0 without points) |
| `totalAmount` | what is left to pay or finance (after points) |
| `discountAmount` | merchant and bank discounts only (unchanged meaning) |
| `lines[].discounts[].type` | `LOYALTY_POINTS` for the points share of a line |
| `points` | `{ enabled, available, minPoints, maxPoints, maxDiscount, rate: { points, birr }, rateText, applied, error }`; `null` without a session or if points can't be read (the price never fails because of points) |

### `POST /api/v1/bnpl/orders`

Request adds `redeemPoints` and `requestId` (8–64 of `A–Z a–z 0–9 - _`,
required with points; the app keeps it for retries). For BNPL, `loanAmount`
must be the total **after** points (the existing "price changed" check).

| Outcome | Answer |
|---|---|
| Placed | 201 with the order; `paymentType` is `POINTS` when nothing is left to pay; order lines include their `discounts` |
| Same `requestId` again | 200 with the order placed the first time (nothing new is created, no eligibility check) |
| Points refused (not enough, above the maximum, below the minimum loan, value changed, …) | 400/409 `{ error, field: 'redeemPoints' }`; nothing is created, a BNPL loan application is cancelled |

### `PUT /api/v1/bnpl/orders`

Adds `deliveryCode` for orders paid entirely with points: send the code
first with `POST /api/v1/delivery-otp`, then `PUT { id, status: 'DELIVERED',
deliveryCode }`. The code is used, the order becomes DELIVERED and its stock is
committed in one transaction.

### Merchant dashboard (`GET /api/v1/merchants/dashboard`) (D4)

Revenue stays **net** (what was paid or financed, as with bank discounts).
Added: `loyaltyPoints: { totalDiscount, todaysDiscount, orderValueBeforePoints }`
(delivered orders), `recentOrders[].pointsDiscount`, `paymentTypeBreakdown.points`.
Merchant Orders lines now carry the discount `type`, so the screen can show
points apart from bank discounts.

**Where the bank's payment stands.** The Orders list (`GET /merchants/orders`)
gives each order `bankPays`: what the bank pays the merchant for it (its bank
discounts and loyalty points: `amount`, of which `points`), its `state` and
the `settlement` holding it (`reference`, `status`, `paidOn`,
`paymentReference`), or `null` when the bank funds nothing on the order. The
state is Discount Settlements' own rule (`lineState`), so the two screens
agree: `PENDING_DELIVERY` → `DUE` → `PENDING_APPROVAL` → `APPROVED` → `PAID`, or
`CANCELLED`; `attention` marks a settled discount whose order is no longer
delivered. The response also says who is looking (`viewer`: `MERCHANT` or
`STAFF`). The dashboard adds `bankPays: { toCome, paid, afterDelivery }` over all
the merchant's orders. Both are read-only; if the settlements can't be read,
the orders and the figures are returned without them.

## Order lifecycle

| Event | Points | Merchant |
|---|---|---|
| Order placed | **reserved** (available → reserved) in the order transaction | — |
| Unpaid / not yet delivered | stay reserved while the order is open, like its stock (D2) | — |
| Cancelled (customer, merchant or admin) | **released** right after the cancellation; the 5-minute job catches a missed call | owed nothing (Discount Settlements: cancelled) |
| Delivered: BNPL confirmed by the customer, direct paid (gateway / NIB push callback), points-only confirmed by code | **redeemed** right after (borrower and merchant routes) or by the 5-minute job (payment callbacks, unchanged) | the `LOYALTY_POINTS` rows become **Due** in Discount Settlements |
| Cancelled after delivery (only the original application can) | refunded by the job | Discount Settlements shows *to recover* (existing) |

There is no automatic expiry of unpaid orders in this application. If one is
added later, it cancels the order and the job releases the points.

### Guards added for orders that use points

These apply only to orders with a `LOYALTY_POINTS` discount. Other orders
behave exactly as before.

- A **direct** order paid partly with points can be marked delivered (by the
  customer, or on the merchant/admin Orders screen) only once its payment is
  completed. Normally the payment callback marks it delivered anyway. This
  stops the bank owing the merchant for points on an unpaid order. It's the
  points-only part of R1. The general case, bank discounts on unpaid direct
  orders, is still open as R1.
- A cancelled order that used points can't be reopened on the Orders screen,
  because its points were returned.
- A points-only order can't be marked delivered on the Orders screen; only the
  customer's code completes it.
- Points orders of the earlier affiliate program (no `LOYALTY_POINTS` rows)
  keep their own flow until that program is removed (Phase 8).

## Discount Settlements

`LOYALTY_POINTS` rows are bank discounts (`scope = 'BANK'`), so they are part
of every existing figure, line, approval and payment, with one live settlement
line per row. The *By discount* overview and its Excel sheet show them as
**Loyalty points** (status active), not as a removed rule.

## Reconciliation (daily job, and on demand)

Besides wallet vs ledger and reserved vs open redemptions:

- each reserved, redeemed or refunded redemption must equal its order's
  `LOYALTY_POINTS` rows to the cent;
- **new:** a released redemption on an order that is now DELIVERED is reported
  (the merchant would be owed for points the customer got back).

## Switching it on

1. Apply the migrations (`npm run db:setup` on dev, `prisma migrate deploy` elsewhere).
2. Keep background jobs on (`JOBS_ENABLED`, the default): the redemption job
   redeems orders delivered by the payment callbacks, so it must run whenever
   redemption is on. Nothing else to set since 2026-11-19 (it used to need
   `referral-points` in `GEBEYA_JOBS`).
3. Submit and approve points settings with `redemptionEnabled: true`
   (Points & Rewards → settings; maker-checker).

## Tests

| Spec | Covers |
|---|---|
| `marketplace/domain/points-discount.spec.ts` | exact split, odd cents, full redemption, free lines |
| `points/application/points-domain.spec.ts` | limits, the 2,000/5,000 and BNPL 9,500 examples, minimum loan, value below a cent |
| `points/application/points-services.spec.ts` | plan without writes, value changed at reservation, minimum loan, POINTS type, lifecycle, sweep, reconciliation (including released-but-delivered) |
| `points/application/checkout-points.service.spec.ts` | the marketplace port: limits, refusals, retried request ids, delivery and cancellation never failing |
| `marketplace/.../order-quote.points.spec.ts` | quote with and without points, refusal message, points failure doesn't fail the price, no session |
| `marketplace/.../bnpl-orders.points.spec.ts` | no points = as before; direct partial; points-only → POINTS; BNPL after points and minimum loan; refusal before creation; rollback + loan application cancelled; retried request; code confirmation; paid-first guard; cancellation releases; old points orders untouched |
| `marketplace/.../merchant-orders.points.spec.ts` | cancel releases; no reopening; paid-first guard; points-only not deliverable; orders without points unchanged |

**Not covered by unit tests:** the SQL of the Prisma stores (row lock,
unique `requestId`, the reconciliation query) against SQL Server is part of
Phase 8.
