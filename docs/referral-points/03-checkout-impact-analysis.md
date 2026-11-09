# Checkout redemption: impact analysis

Status: **reviewed; D1–D4 approved as recommended; implemented in Phase 6**
(backend), see [04-checkout-redemption.md](04-checkout-redemption.md). The
analysis below is kept as written before the implementation.

## Summary

- **One change point.** Order pricing gets a final step: the points discount.
  Every payment path already charges `Order.totalAmount` (the BNPL loan must
  equal the priced total; a gateway payment must equal `order.totalAmount`).
  So once pricing lowers the total, direct payment, BNPL financing, the loan,
  its instalments, its accounting and the merchant disbursement all use the
  reduced amount without changes to their code.
- **Mini-app only.** Only the super-app mini-app sends points. Telegram and
  the web shop (the only users of NIB USSD Push and YagoutPay) are unchanged.
- **Off by default.** Redemption is off until an approved points setting turns
  it on (version 0: off). With it off, or when an order does not ask for
  points, every flow behaves exactly as today.
- **The merchant is made whole.** The points discount is a bank-funded
  `LOYALTY_POINTS` discount on the order lines, which Discount Settlements
  already owes to the merchant.
- **Four decisions** are listed at the end (D1–D4).

## 1. Order pricing

| | Today | After Phase 6 |
|---|---|---|
| Where | `orderPricingScript.priceOrderItems` (all channels) | unchanged |
| Steps | unit price → merchant discounts → bank discounts | + **points discount, last** (mini-app orders that ask for it) |
| Storage | one `OrderItemDiscount` per discount and line (`scope` BANK or MERCHANT) | + rows with `scope = 'BANK'`, `type = 'LOYALTY_POINTS'`, `discountRuleId = 'LOYALTY_POINTS'`, `name = 'Loyalty points'`, `value` = points on the line |
| Quote (`POST /api/bnpl/quote`) | basket price | also accepts `redeemPoints`; returns the customer's limits (available, minimum, maximum for this order, rate) and the total after points |

**Rounding.** All in whole cents and whole points:
`discount = floor(points × rate)`, at most
`floor(total × maxRedemptionPercent / 100)` and, for BNPL, at most total − 1 ETB.
The discount is spread over the order lines in proportion to their totals
after the other discounts, largest remainder first, so the line amounts add up
exactly (the same allocation the discount engine uses).

**Risk:** `OrderItem.lineTotal` and `OrderItemDiscount.amount` are `Float`
columns (unchanged). **Mitigation:** amounts are worked out in cents, and the
points reconciliation checks that each redemption equals the `LOYALTY_POINTS`
rows of its order.

## 2. Placing a mini-app order (`POST /api/bnpl/orders`)

New optional fields: `redeemPoints` (whole points) and `requestId` (required
with points). In order:

1. **Repeated request:** if a redemption with this `requestId` exists, its
   order is returned and nothing new is created.
2. Price the basket as today, then plan the points against the customer's
   wallet and the policy in force.
3. **BNPL:** the app sends `loanAmount` = the total after points; the existing
   "price changed" check compares it with the server's figure.
4. The referral code is checked (Phase 3, already live behind the rules switch).
5. **One database transaction:** the order (total after points, lines with
   their `LOYALTY_POINTS` rows), stock reservation, the referral, and the
   points reservation (`PointsRedemption` + `RESERVE` ledger entry, which
   locks the wallet row). If any of them fails, nothing is kept, and the BNPL
   loan application is cancelled (as today for out-of-stock).

**Concurrency:** two checkouts using the same wallet run one after the other
(row lock). The second one is refused with *"Your points changed…"* if the
points are gone. A deadlock victim is rolled back whole; the app retries with
the same `requestId`.

## 3. Direct payment – super-app gateway

| | Today | After |
|---|---|---|
| Initiate | refuses `amount ≠ order.totalAmount` and `amount = 0` | unchanged; the app sends the reduced total |
| Callback | order `DELIVERED`, stock committed, payment `COMPLETED` | unchanged (no edit to this production path) |
| Money | the reduced amount reaches the provider's collection account | the points part is paid to the merchant through Discount Settlements |
| Points | — | reserved at placement; **redeemed** by the sweep within 5 minutes of `DELIVERED` |
| Failed payment | order stays open; the customer can pay again | points stay reserved while the order is open (D2) |

## 4. BNPL

| | Today | After (10,000 ETB order, 500 ETB of points) |
|---|---|---|
| Loan application | `loanAmount` = priced total | 9,500 |
| Loan on delivery | `loanApp.loanAmount` | 9,500: the same code, the reduced amount |
| Instalments, service fee, inclusive tax, journal entries | from the loan amount | from 9,500 (unchanged code) |
| Merchant | CBS disbursement of the loan, net of inclusive tax | the same, plus 500 through Discount Settlements |
| Repayments | — | never earn or move points |

**Product limits:** `LoanProduct.minLoan`/`maxLoan` are not checked at BNPL
order creation today. With points, the financed amount can fall below a
product's minimum (D3).

## 5. NIB USSD Push and YagoutPay

Started only from Telegram and the web shop (`telegram/.../payments.script.ts`)
with `amount = order.totalAmount`. Those channels send no points and no codes
in Phase 6, so their flows, callbacks and settlement are unchanged. If points
are offered there later, the charge is already the reduced total; only orders
paid entirely with points need §7.

## 6. Discount Settlements

- `LOYALTY_POINTS` rows have `scope = 'BANK'`, so they are part of every
  existing figure: **Due** when the order is delivered, nothing when it is
  cancelled first, one live settlement line per row (filtered unique index),
  paid once by the existing prepare → approve → pay → record cycle.
- **Changes in Phase 6:** "Loyalty points" shown as its own discount in the
  overview, lines and Excel files (they already group by discount); the
  merchant Orders screen shows points separately from bank discounts (it
  groups by scope today, so it would show them as bank discounts).
- **Reconciliation:** the points job checks each redemption against its
  order's `LOYALTY_POINTS` rows and each wallet against its ledger daily.
- **Existing risk:** a merchant or admin can mark an **unpaid** direct order
  delivered on the Orders screen. That already makes its bank discounts due,
  and would make its points discount due too (R1).

## 7. Orders paid entirely with points

There is no payment event: the gateway refuses 0, and BNPL needs something to
finance. **Proposal:** such orders get `paymentType = 'POINTS'` (already
excluded from credit exposure and refused "delivered" from the merchant
screen). They are DIRECT-only, follow the usual merchant confirmation, and
the **customer confirms delivery with the existing delivery code** (as BNPL
does). On `DELIVERED`, the points are redeemed and the merchant's
settlement is due. **Alternative:** mark them paid (`DELIVERED`) at
placement, like a direct order whose payment succeeded; then the bank owes
the merchant before the customer has the goods (D1).

## 8. Cancellation

Customer (`bnpl-orders.route.ts` PUT), merchant or admin
(`merchant-orders.route.ts` PUT): after the cancellation commits, a
non-blocking call releases the order's points (replacing the old
`releasePointsOrder` hook). The sweep catches a failed call within 5 minutes.
A delivered order can't be cancelled in this application; if the original
application cancels one, the sweep refunds the points and Discount
Settlements flags the merchant amount *to recover* (existing).

## 9. Other screens and reports

| Place | Effect |
|---|---|
| Merchant dashboard revenue (Σ `totalAmount` of delivered orders) | net of points, as it is already net of bank discounts (D4) |
| Mini-app order history | the order shows a *Loyalty points −500 ETB* discount line |
| Loan and repayment reports | BNPL loan amounts are the financed amount, after points |
| Referral earning | on the amount paid or financed after points (already implemented) |

## 10. What does not change

The discount engine for merchant and bank discounts; the gateway, NIB USSD
Push and YagoutPay code and callbacks; loan creation, disbursement and
accounting code; stock reservation; the settlement payment workflow; the
Telegram and web shop checkouts.

## 11. Risks

| Risk | Mitigation |
|---|---|
| Points spent twice by parallel requests | wallet row lock; guard *available ≥ points*; unique `requestId` and `orderId` on redemptions; unique ledger keys |
| Order created but points not reserved (or the reverse) | one database transaction for both |
| Bank pays a merchant twice for the same points | one live settlement line per discount row (database index); one redemption per order |
| Discount differs from the points' value | integer arithmetic, floor rounding; daily reconciliation of redemption vs order rows |
| Release after cancellation missed | direct call plus the 5-minute sweep |
| Production checkout regression | no change when `redeemPoints` is absent; redemption off by default; route tests cover "no points" as today |

## 12. Tests planned for Phase 6

Pricing with points (final step, exact allocation); direct partial; direct
full (§7); BNPL partial and the 1 ETB minimum; repeated `requestId`; two
checkouts on one wallet; cancellation releases; delivery redeems; settlement
includes `LOYALTY_POINTS`; an order with neither points nor a code is created
exactly as today.

## Decisions (approved)

| | Approved |
|---|---|
| **D1** | Orders paid entirely with points are confirmed with the customer's delivery code; never delivered or completed at placement. |
| **D2** | Points of an unpaid direct order stay reserved while the order is active, like its stock; released as soon as it is cancelled (or expires, if expiry is ever added). |
| **D3** | A BNPL order is refused when points would bring the amount to finance below the product's minimum loan; checked on the server before the points are reserved. |
| **D4** | Merchant dashboard revenue is net of points, as with bank discounts; the order value before points and the bank-funded points discount are shown separately. |
| R1 | Open. Phase 6 adds the points part only: a direct order that used points is marked delivered only once paid. |

### The questions as asked

| | Question | Recommendation |
|---|---|---|
| **D1** | Orders paid entirely with points: confirmed by the customer's delivery code, or paid at placement? | Delivery code |
| **D2** | Points of an unpaid direct order: stay reserved until the order is cancelled, or are released after a time limit? (A time limit means cancelling unpaid orders automatically, which nothing does today.) | Stay reserved, like the order's stock |
| **D3** | BNPL after points below the product's `minLoan`: refuse the order, or allow it as today's flow does? | Refuse: *"With these points the amount to finance is below this product's minimum"* |
| **D4** | Merchant dashboard revenue: net of points (as with bank discounts today) or gross? | Net, consistent with bank discounts; Discount Settlements shows what the bank owes |
| R1 | Not blocking: stop merchants and admins from marking an unpaid direct order delivered. | A separate change, because it affects bank discounts too |
