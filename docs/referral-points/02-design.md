# Phase 2 – Design: Affiliate Referral and Points & Rewards

Status: agreed design (2026-11-05). Business decisions are in
[README.md](README.md#business-decisions); what the codebase looks like today is
in [01-assessment.md](01-assessment.md).

## 1. Shape

Two new backend modules, each with the repository's newer layering
(`domain` pure rules → `application` services and ports → `infrastructure`
Prisma stores, jobs, approval handlers → `presentation` controllers):

| Module | Owns | Used by |
|---|---|---|
| `modules/points` – **Points & Rewards** | the central wallet (one per customer), the immutable points ledger, the global exchange rate and redemption policy, redemptions, manual adjustments, reconciliation | referrals (credits earned points), marketplace checkout (reserves and redeems points), any future loyalty campaign |
| `modules/referrals` – **Affiliate Referral** | affiliates and codes, per-order referral attribution, earning rules, commissions (in points) | marketplace checkout (attaches a code to an order) |

The points module knows nothing about referrals: a credit is "N points from
source *S*". The referral module never touches wallet balances directly; it
calls the points module's ledger port.

The old `modules/affiliates` keeps running unchanged until the new screens
replace it (Phase 7) and is removed in Phase 8. Its tables are left in place
(see §9).

## 2. Tables (all new; additive migration)

Money columns are `Decimal(18,2)`; points are `Int`. No `Float` in new tables.

### 2.1 Points & Rewards

**`PointsWallet`** – one per customer (`customerId` = `Borrower.id`, the phone number).

| Column | Meaning |
|---|---|
| `customerId` (unique) | wallet owner |
| `pendingPoints` | earned, waiting for the return window |
| `availablePoints` | spendable (may go below zero only through a reversal of already-available points; spending needs a positive balance) |
| `reservedPoints` | held for open orders |
| `totalEarned`, `totalRedeemed`, `totalReversed`, `totalAdjusted` | lifetime totals |
| `version` | bumped on every change (row lock + optimistic check) |

CHECK constraints: `pendingPoints >= 0`, `reservedPoints >= 0`.

**`PointsTransaction`** – the ledger. Insert-only; no code path updates or deletes a row.

| Column | Meaning |
|---|---|
| `reference` (unique) | shown to people, `PTS-YYMMDD-XXXXXXXX` |
| `idempotencyKey` (unique) | one row per business event, e.g. `EARN:<commissionId>`, `RESERVE:<orderId>` |
| `walletId` | |
| `type` | see §4.1 |
| `points` | the signed headline amount |
| `pendingDelta`, `availableDelta`, `reservedDelta` | what the row does to each balance |
| `pendingAfter`, `availableAfter`, `reservedAfter` | balances after the row (statements, reconciliation) |
| `sourceType`, `sourceId` | `REFERRAL_COMMISSION`, `ORDER` or `ADJUSTMENT`, and its id |
| `ratePoints`, `rateBirrCents`, `birrAmount` | exchange-rate snapshot and Birr value, on redemption rows |
| `note`, `createdById`, `approvedById` | adjustments: reason, maker, checker |

**`PointsRedemption`** – one per order that uses points.

| Column | Meaning |
|---|---|
| `orderId` (unique), `customerId`, `walletId` | |
| `requestId` (unique) | the app's idempotency key for the checkout request |
| `points`, `discountAmount` | points used and their Birr value |
| `ratePoints`, `rateBirrCents`, `configVersion` | snapshot of the rate and policy used |
| `status` | `RESERVED` → `REDEEMED`, or `RELEASED`; `REFUNDED` after a full refund |
| `refundedPoints` | partial refunds |

**`PointsConfigurationVersion`** – the global rate and redemption policy, one
row per approved change (old and new values = consecutive versions).

| Column | Meaning |
|---|---|
| `version` (unique) | the highest is in force |
| `ratePoints`, `rateBirrCents` | "*ratePoints* points = *rateBirrCents*/100 ETB", default **10 points = 1 ETB** |
| `redemptionEnabled` | default **off** |
| `minRedemptionPoints` | default 100 |
| `maxRedemptionPercent` | `Decimal(5,2)`, 1–100, default 100 (100 = full redemption allowed) |
| `createdById`, `approvedById`, `changeRequestId`, `createdAt` | who, who approved, when |

### 2.2 Affiliate Referral

**`ReferralAffiliate`**

| Column | Meaning |
|---|---|
| `customerId` (unique) | the linked customer account (`Borrower.id`), also its wallet. Admin-added agents need one too |
| `code` (unique) | 4–16 letters/digits; reserved words refused |
| `name`, `source` (`SELF`, `ADMIN`), `status` (`ACTIVE`, `INACTIVE`), `statusReason`, `createdById` | |

**`OrderReferral`** – one per order that carries a code. Written in the
order's own database transaction and never updated except its `status`.

| Column | Meaning |
|---|---|
| `orderId` (unique, FK `Order`) | one code per order |
| `affiliateId`, `customerId` (the buyer), `codeUsed` | |
| `ruleVersion`, `paymentType` | the earning rules and payment type at checkout |
| `status` | `ATTRIBUTED` → `EARNED`, `NOT_ELIGIBLE` or `CANCELLED`, with `statusReason` |

**`ReferralCommission`** – the points an order earned.

| Column | Meaning |
|---|---|
| `orderId` (unique), `orderReferralId` (unique) | one commission per order and rule set: duplicates are impossible |
| `affiliateId`, `walletCustomerId`, `ruleVersion`, `ruleSnapshot` | |
| `eligibleAmount` | the amount the points were worked out on |
| `points`, `reversedPoints` | |
| `status` | `PENDING` → `AVAILABLE`; `CANCELLED` (before available) or `REVERSED` (after) |
| `holdUntil`, `availableAt`, `closedAt`, `reason` | |

**`ReferralRuleSetVersion`** – the earning rules, one row per approved change.

## 3. Earning

### 3.1 Rules (one rule set, versioned, maker-checker)

| Setting | Default |
|---|---|
| `enabled` (codes accepted at checkout) | off |
| `paymentTypes.direct`, `paymentTypes.bnpl` | on, on |
| `reward` | `FIXED` *n* points per order, or `PER_AMOUNT` *n* points per 100 ETB of eligible amount (2 decimals) |
| `minPointsPerOrder`, `maxPointsPerOrder` | none |
| `minEligibleAmount` | 1 ETB (an order with nothing paid in money never earns, so points can't earn points) |
| `holdDays` (return window) | **7** |
| `monthlyCapPoints` (per affiliate), `budgetPoints` (program) | none |
| `maxReferredOrdersPerAffiliatePerDay` | none |
| `selfRegistration` | on; `minRepaidLoans` 0; `blockIfOverdue` on; NPL customers always refused |

Earning rules produce points directly. They never read the exchange rate, so
changing the rate never changes what an order earns.

### 3.2 When an order earns

The **eligible amount** is what the customer actually pays or finances: the
order total after merchant discounts, bank discounts and points.

An order **qualifies** when it is `DELIVERED` and:

- DIRECT: a `COMPLETED` direct payment exists for it, or it was paid entirely with points;
- BNPL: its loan exists and its disbursement to the merchant succeeded.

The sweep job (`gebeya:referral-earnings`, every 5 minutes) reads open
`OrderReferral` rows and:

1. `CANCELLED` order → referral `CANCELLED`.
2. Qualifying order → works out the points with the rules of `ruleVersion`
   (§3.3), and in **one transaction**: commission `PENDING`
   (`holdUntil` = now + `holdDays`), ledger `EARN_PENDING` (+pending),
   referral `EARNED`. Inactive affiliate, payment type off, below the
   minimum or caps used up → referral `NOT_ELIGIBLE` with the reason.
3. `PENDING` commissions past `holdUntil` whose order is still delivered →
   `AVAILABLE`, ledger `EARN_RELEASE` (pending → available).
4. `PENDING` commissions whose order is no longer delivered → `CANCELLED`,
   ledger `EARN_CANCEL` (−pending).

BNPL instalment repayments are never events: a commission belongs to the
purchase. Nothing in the order or payment code waits for this job.

### 3.3 Rounding

- `FIXED`: the configured points.
- `PER_AMOUNT`: `floor(eligibleCents × rateHundredths / 1,000,000)` (whole points, rounded down).
- Then min/max per order, then the monthly cap and the budget (lowered to fit; nothing recorded when no room is left).

### 3.4 Reversals

- A refund of the whole order: `PENDING` → `CANCELLED`; `AVAILABLE` → `REVERSED` (ledger `REVERSAL`, −available).
- A partial refund: points worked out again on the new eligible amount; the difference is reversed.
- This application has no refund flow yet, so these are services with tests,
  called by cancellation today and by refunds when that feature exists.

## 4. Points

### 4.1 Ledger rows and what they do

| Type | pending | available | reserved | Source |
|---|---|---|---|---|
| `EARN_PENDING` | + | | | commission recorded |
| `EARN_RELEASE` | − | + | | return window over |
| `EARN_CANCEL` | − | | | order no longer delivered before release |
| `REVERSAL` | | − | | refund after release |
| `RESERVE` | | − | + | order placed with points |
| `RESERVE_RELEASE` | | + | − | order cancelled before it was paid |
| `REDEEM` | | | − | order paid/delivered |
| `REDEEM_REFUND` | | + | | redeemed order refunded or cancelled later |
| `ADJUST` | | ± | | approved manual adjustment |

Every wallet change is one transaction that (1) locks the wallet row,
(2) returns the existing row if the idempotency key is already posted,
(3) checks the guards (enough available, no negative pending or reserved),
(4) updates the wallet and (5) inserts the ledger row. A deadlock victim is
retried. **Reconciliation** checks, for every wallet, that each balance equals
the sum of its deltas, and that each `REDEEMED` redemption equals the
`LOYALTY_POINTS` discounts on its order.

### 4.2 Rate and rounding

- Value of *P* points: `floor(P × rateBirrCents / ratePoints)` cents. The bank never pays more than points are worth.
- Most points an order can take: `floor(maxDiscountCents × ratePoints / rateBirrCents)`.
- `maxDiscountCents = floor(orderCents × maxRedemptionPercent / 100)`; for BNPL also at most `orderCents − 100` (at least 1 ETB financed).
- A redemption keeps the rate it used; changing the rate never changes a past redemption.

### 4.3 Redemption lifecycle (Phase 6)

| Step | When | Ledger |
|---|---|---|
| reserve | order placed, in the order's transaction | `RESERVE` |
| redeem | order `DELIVERED` (DIRECT paid, BNPL delivered; a fully points-paid order at placement) | `REDEEM` |
| release | order `CANCELLED` before it was delivered | `RESERVE_RELEASE` |
| refund | a redeemed order is refunded or cancelled later | `REDEEM_REFUND` |

Cancellation paths call release straight away; the sweep job
(`gebeya:points-redemptions`, every 5 minutes) catches anything missed.

### 4.4 Merchant settlement of points

The points discount is stored on the order lines as `OrderItemDiscount` rows
with `scope = 'BANK'`, `type = 'LOYALTY_POINTS'`, `discountRuleId =
'LOYALTY_POINTS'`, allocated over the lines by largest remainder in cents. The
existing Discount Settlements module owes them to the merchant like any bank
discount, so the merchant receives the full selling amount: the money paid or
financed, plus the points discount from the bank. Duplicate payment is
prevented by the existing filtered unique index (one live settlement line per
discount row) and by `PointsRedemption.orderId` being unique.

## 5. Approvals (maker-checker)

| Request (`PendingChange.entityType`) | Permission | Applies |
|---|---|---|
| `ReferralRuleSet` | `affiliates` | new rule set version |
| `PointsConfiguration` | `points` | new rate and redemption policy version |
| `PointsAdjustment` | `points` | an `ADJUST` ledger row (maker and checker recorded) |

Only one request of each kind can wait at a time; nobody approves their own.
Automatic (no approval): self-registration, admin-added affiliates and
activation (audited), attribution, earning, release, redemption.

## 6. Jobs

Registered on every backend and run where background jobs are on
(`JOBS_ENABLED`, the default); the scheduler's key/value lock runs each once
per interval across servers. (As first built, they ran only with
`referral-points` in `GEBEYA_JOBS`; since 2026-11-19 nothing needs to be set,
see [07-release.md](07-release.md#referred-orders-that-stay-waiting-2026-11-19).)

| Job | Every | Does |
|---|---|---|
| `gebeya:referral-earnings` | 5 min | §3.2 |
| `gebeya:points-redemptions` | 5 min | §4.3 sweep |
| `gebeya:points-reconciliation` | 24 h | §4.1 checks; writes an audit log entry and logs every mismatch |

Every step is idempotent, so running a job twice, or in two processes, never
posts twice.

## 7. Security

- Customer endpoints are `@BorrowerAccess()`; every read and write is scoped to the session's `borrowerId`. Staff endpoints need the `affiliates` or `points` flags.
- Self-referral: refused when the buyer's linked phone numbers and the affiliate's linked phone numbers overlap.
- Points, discounts and totals are always worked out on the server; the app sends only the code, the points it wants to use and a request id.
- Code checks are rate-limited per customer (5 failures in 15 minutes).

## 8. API (v1)

Customer (mini-app): `GET /referrals/me`, `POST /referrals/me/register`,
`POST /referrals/validate-code`, `GET /points/me`, `GET /points/me/transactions`.
Checkout (Phase 6): `POST /bnpl/quote` and `POST /bnpl/orders` accept
`referralCode`, `redeemPoints` and `requestId`.
Staff: `/referrals/overview`, `/referrals/affiliates`, `/referrals/orders`,
`/referrals/commissions`, `/referrals/rules`, `/points/overview`,
`/points/config`, `/points/wallets`, `/points/transactions`,
`/points/adjustments`, `/points/reconciliation`.

## 9. Retiring the old implementation

1. Phase 7 replaces the screens; Phase 8 removes `modules/affiliates`, its
   jobs, approval types, env settings and the old points-order branches.
2. The 12 old tables stay. A drop migration is written only after the
   production check in [01-assessment.md §1.2](01-assessment.md#12-production-state-not-verifiable-from-here)
   and confirmation that the original application no longer uses them.
