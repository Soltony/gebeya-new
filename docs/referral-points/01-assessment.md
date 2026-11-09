# Phase 1 – Assessment: current affiliate implementation and its dependencies

Status: complete (2026-11-05). Scope: the affiliate rebuild described in
[README.md](README.md). Nothing in the codebase was changed in this phase.

## 1. Database

### 1.1 The database is shared with the original application

- The original Gebeya application (`../gebeya`) and this application use **one
  SQL Server database** and one `_prisma_migrations` history (MIGRATION.md;
  [affiliate-program-manual.md](../affiliate-program-manual.md) §1.2;
  [discount-settlement-manual.md](../discount-settlement-manual.md) §5).
- The original application's `main` branch (and `origin/main`) **contains the
  full affiliate feature**: commits *"Merge branch 'affiliate' into main"* and
  *"feat(affiliate): implement points transfer functionality"*, and the four
  affiliate migrations:
  `20261002090000_add_affiliate_program`, `20261003090000_affiliate_self_service`,
  `20261006090000_affiliate_points`, `20261028090000_affiliate_account`.
  This application carries the same four files, byte for byte.
- The original application has **no** `OrderItemDiscount`, `DiscountSettlement`
  or `DiscountSettlementLine` model. Rows added there are invisible to it.

### 1.2 Production state: not verifiable from here

This workspace has no production (or any) database connection. Whether the
four affiliate migrations are applied in production, and whether the 12 tables
hold data, must be checked by someone with access:

```sql
SELECT migration_name, finished_at
FROM _prisma_migrations
WHERE migration_name LIKE '%affiliate%'
ORDER BY migration_name;

-- If the tables exist: are they empty?
SELECT 'AffiliateProgram' t, COUNT(*) n FROM AffiliateProgram UNION ALL
SELECT 'Affiliate', COUNT(*) FROM Affiliate UNION ALL
SELECT 'AffiliateReferral', COUNT(*) FROM AffiliateReferral UNION ALL
SELECT 'AffiliateCommission', COUNT(*) FROM AffiliateCommission UNION ALL
SELECT 'AffiliatePointTransaction', COUNT(*) FROM AffiliatePointTransaction UNION ALL
SELECT 'AffiliateTransfer', COUNT(*) FROM AffiliateTransfer UNION ALL
SELECT 'AffiliatePayout', COUNT(*) FROM AffiliatePayout;
```

### 1.3 Consequence: additive migrations only

Because the original application's deployed code reads and writes the 12
affiliate tables, and production state is unknown:

- The rebuild adds **new tables with new names**. It does not drop, rename or
  alter any of the 12 affiliate tables.
- Shared tables (`Order`, `OrderItem`, `OrderItemDiscount`) get only new rows
  or new nullable/defaulted columns, the same rule MIGRATION.md applies to
  `User` and `Role`.
- Dropping the 12 obsolete tables is a **separate, later migration**, gated on:
  (1) the query above run in production, (2) the original application's
  affiliate code retired or confirmed undeployed, (3) a backup.
  See [02-design.md §9](02-design.md#9-retiring-the-old-implementation).

## 2. The current affiliate implementation

| | |
|---|---|
| Size | ≈ 19,000 lines: backend `modules/affiliates` ≈ 9,800 (scripts 6,549, rules 2,854), frontend `features/affiliates` ≈ 9,600 |
| Tables | 12: `AffiliateProgram`, `AffiliateProgramVersion`, `Affiliate`, `AffiliateReferral`, `AffiliateCommission`, `AffiliatePointTransaction`, `AffiliatePointsSettingsVersion`, `AffiliateAccount`, `AffiliateAccountEntry`, `AffiliateTransfer`, `AffiliatePayoutBatch`, `AffiliatePayout` |
| Jobs | `gebeya:affiliate-commissions` (daily), `gebeya:affiliate-payouts` (15 min), only when `affiliate-service` is in `GEBEYA_JOBS` |
| Approval types | 7: `AffiliateProgram`, `Affiliate`, `AffiliatePayoutBatch`, `AffiliatePointsSettings`, `AffiliatePointAdjustment`, `AffiliateAccount`, `AffiliateAccountMovement` |
| Permission module | `affiliates` (R/C/U) |
| Env | `AFFILIATE_PAYOUT_URL`, `AFFILIATE_PAYOUT_PROVIDER_ID`, `AFFILIATE_JOB_INTERVAL_MINUTES`, `AFFILIATE_PAYOUT_SMS` |

### 2.1 Where other code depends on it

| Place | Dependency | Fate |
|---|---|---|
| `app.module.ts` | imports `AffiliatesModule` | replaced by the new modules |
| `marketplace/.../bnpl-orders.route.ts` | `transfersScript.releasePointsOrder`; refuses DELIVERED for `paymentType = 'POINTS'` | points-order branches removed with the old points flow |
| `marketplace/.../merchant-orders.route.ts` | same for merchants/admins | same |
| `loans/.../borrower-validation.script.ts` | excludes `DIRECT` and `POINTS` orders from credit exposure | `POINTS` stays excluded (old rows) |
| `gebeya-core/domain/entity-permissions.ts` | 7 entity types → `affiliates` | new entity types added, old ones removed with the old module |
| `authorization/domain/permission-catalogue.ts` | `affiliates` description | kept (referral admin), `points` added |
| `config/env.schema.ts`, `app-config.ts` | `AFFILIATE_*` | removed with the old module |
| `change-requests` approval detail (frontend) | renders affiliate requests | new request types rendered |
| Frontend: `/admin/affiliates`, `/earn`, BFF `app/api/affiliates/*`, `api/earn`, `api/referral-code` | admin console, Earn page, code box | replaced in Phase 7 |
| Frontend: borrower-portal shop (`shop-browse`, `shop-item-detail`), `dashboard-client`, `history-client` | Earn chip, code box, *Pay with points* | replaced in Phases 6–7 |
| `backend/scripts/mock-cbs.js`, `prisma/seed.ts` | payout endpoint, seed rows | trimmed |

## 3. Order and payment flows (as they are today)

### 3.1 Pricing

`orderPricingScript.priceOrderItems` ([order-pricing.script.ts](../../backend/src/modules/marketplace/infrastructure/scripts/order-pricing.script.ts))
prices every channel: unit price (variant + options) → merchant discounts →
bank discounts ([discount-engine.ts](../../backend/src/modules/marketplace/domain/discount-engine.ts),
cents-exact, largest-remainder allocation). Each discount is stored per order
line as an `OrderItemDiscount` (`scope` BANK/MERCHANT). `Order.totalAmount` is
the sum of discounted line totals.

### 3.2 Channels and payment

| Channel | Order created in | Payment | Amount charged | Merchant paid by |
|---|---|---|---|---|
| Mini-app (super-app) BNPL | `bnpl-orders.route.ts` POST | loan created on delivery confirmation | `LoanApplication.loanAmount`, which must equal the priced total (±0.01) at order time | CBS disbursement of the loan (net of inclusive tax) to `Merchant.accountNumber` |
| Mini-app DIRECT | `bnpl-orders.route.ts` POST | super-app gateway (`direct-payment-initiate.route.ts`) | must equal `order.totalAmount` (±0.005); `0` is refused | the customer's payment goes to a loan provider's **collection account**; merchant settlement for direct orders happens outside Gebeya |
| Telegram / web shop DIRECT | `telegram/.../orders.script.ts` `createTelegramOrder` | NIB USSD push or YagoutPay (`telegram/.../payments.script.ts`) | `order.totalAmount` | as above |
| Old points order | `affiliates/.../transfers.script.ts` | Affiliate Program account via CBS | full total in points | CBS transfer on delivery code |

All three channels identify the customer by phone number (`Order.borrowerId`).

### 3.3 State changes

| Transition | Where |
|---|---|
| placed → `PENDING_MERCHANT_CONFIRMATION` or `ON_DELIVERY` | order creation |
| DIRECT paid → `DELIVERED` ("paid means delivered") | gateway callback (`payment-callback.route.ts`), NIB push settle (`push-payments.script.ts`), YagoutPay (via the same settle) |
| BNPL `ON_DELIVERY` → `DELIVERED` + loan + disbursement | customer delivery confirmation (`bnpl-orders.route.ts` PUT, after the delivery OTP) |
| any → `DELIVERED` | merchant/admin Orders screen (`merchant-orders.route.ts`), **including unpaid DIRECT orders and BNPL orders without a loan** |
| → `CANCELLED` | customer (`bnpl-orders.route.ts`, `telegram orders.script.ts`), merchant/admin (`merchant-orders.route.ts`) |
| `DELIVERED` → anything | refused in this application (final); the original application still could |

There is **no** automatic cancellation of unpaid orders, **no** refund or return
flow, and **no** `deliveredAt` timestamp on `Order`.

### 3.4 Discount Settlements

[`modules/discount-settlements`](../../backend/src/modules/discount-settlements) owes merchants every
`OrderItemDiscount` with `scope = 'BANK'`: *Due* once the order is DELIVERED,
nothing when CANCELLED. One live `DiscountSettlementLine` per discount
(filtered unique index), one settlement per transfer reference. Prepared by a
maker, approved by a different person, paid from core banking, recorded with
the FT number.

## 4. Gaps between the specification and the codebase

| Specification assumes | Codebase | Design response |
|---|---|---|
| Refunds (full and partial) trigger reversals | No refund or return flow; delivered orders are final | Reversal and partial-refund recalculation built and tested as services; wired to cancellation now, to refunds when that feature exists |
| Reliable events or an outbox | In-process event bus only (lost on restart) | Idempotent sweep job over open referrals and redemptions; direct calls on cancellation as a fast path |
| Exact decimal money | `Order.totalAmount`, `OrderItem.lineTotal`, `OrderItemDiscount.amount` are `Float` | New columns use `Decimal(18,2)` and integer points; all arithmetic in integer cents; existing `Float` columns are not converted (out of scope) |
| Fulfilment event | "Paid means delivered" for DIRECT; merchants can mark any order DELIVERED | Qualifying = DELIVERED **and** (DIRECT: a COMPLETED direct payment, or fully paid by points; BNPL: a successful loan disbursement) |
| A zero amount can be paid | Gateway refuses `amount = 0` | A fully points-paid order is marked paid at placement (Phase 6, see impact analysis) |
| Reservations are released when payment fails | Unpaid orders are never cancelled automatically; a failed payment can be retried | Points stay reserved while the order is open; released on cancellation (decision listed in the impact analysis) |

## 5. Test baseline (before any change)

- Backend `npx vitest run`: **94 files, 864 tests, all passing**. Vitest also
  reports 9 unhandled rejections (`Invalid AppCore backend configuration`)
  because this workspace has no `backend/.env`; they are environmental and
  pre-existing.
- Backend `npm run typecheck`: clean.
