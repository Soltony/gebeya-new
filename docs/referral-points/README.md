# Affiliate Referral and Points & Rewards – rebuild

The test-only affiliate program (cash payouts, points spent through CBS
transfers) is replaced by a per-order referral program that earns points into
one central customer wallet, spent as a discount at checkout, on every channel
(the super-app mini app, the web shop and the Telegram Mini App). The old
program was never deployed to production; its code is removed, its tables are
kept until their removal is confirmed.

| Document | Content |
|---|---|
| [01-assessment.md](01-assessment.md) | Phase 1: the current implementation, the shared database, order and payment flows, gaps |
| [02-design.md](02-design.md) | Phase 2: modules, tables, states, rounding, jobs, approvals, API |
| [03-checkout-impact-analysis.md](03-checkout-impact-analysis.md) | Before Phase 6: impact on pricing, direct payment, BNPL, NIB USSD Push, YagoutPay and Discount Settlements; the approved decisions D1–D4 |
| [04-checkout-redemption.md](04-checkout-redemption.md) | Phase 6: points at checkout – API, order lifecycle, guards, settlement, reconciliation, switching it on |
| [05-admin-and-earn.md](05-admin-and-earn.md) | Phase 7: the Referrals & points admin page, the Earn page, the checkout and order screens, merchant screens, what was removed |
| [06-testing.md](06-testing.md) | The automated tests, the end-to-end test on SQL Server, and a step-by-step walkthrough by hand |
| [07-release.md](07-release.md) | Phase 8: the web shop and Telegram, removal of the old program, security review, deployment checklist |

## Business decisions

1. A customer (or an admin-added agent with a linked customer account) becomes an affiliate and gets a unique code.
2. A code belongs to **one order**. No permanent customer-to-affiliate link; a customer can use different codes on different orders, and the same affiliate can earn from the same customer again. One code per order. No multi-level commissions.
3. Only the referring affiliate earns, in **points**. No cash commissions, payouts, withdrawals, transfers between customers or separate affiliate wallet.
4. Points are earned on the **actual eligible purchase amount**: after merchant discounts, bank discounts and points discounts.
5. Points become available after a **7-day return window** (configurable).
6. One central wallet per customer. One global exchange rate (e.g. 10 points = 1 ETB), set outside the referral program; each redemption keeps the rate it used.
7. Points are redeemed at checkout as a full or partial discount, applied as the **final pricing step**, for Direct Payment and BNPL alike.
8. The **bank funds** the points discount. It is a `LOYALTY_POINTS` bank discount settled to merchants through the existing Discount Settlements module, so merchants receive the full selling amount.
9. Maker-checker for earning rule changes, the exchange rate, the redemption policy and manual points adjustments. Referral processing, commission calculation and redemption are automatic.
10. Database: additive migrations only until the production database and the original application's use of the old tables are confirmed (see [01-assessment.md §1](01-assessment.md#1-database)).

## Progress

| Phase | Status |
|---|---|
| 1. Assessment | done – [01-assessment.md](01-assessment.md) |
| 2. Design | done – [02-design.md](02-design.md) |
| 3. Affiliate registration and referral attribution | done (backend) – see below |
| 4. Points & Rewards module | done (backend) – see below |
| 5. Earning from order events | done (backend) – see below |
| Impact analysis (checkpoint before Phase 6) | done – [03-checkout-impact-analysis.md](03-checkout-impact-analysis.md); D1–D4 approved as recommended |
| 6. Checkout redemption | done (backend) – [04-checkout-redemption.md](04-checkout-redemption.md) |
| 7. Admin dashboard and Earn page | done – [05-admin-and-earn.md](05-admin-and-earn.md) |
| 8. Web shop and Telegram, old program removed, end-to-end tests, security review, release | done – [07-release.md](07-release.md), [06-testing.md](06-testing.md); dropping the old tables waits for confirmation |

## Built (Phases 3–8)

**Modules:** `backend/src/modules/referrals` (affiliates, per-order attribution,
earning rules, earning job) and `backend/src/modules/points` (wallet, ledger,
exchange rate and redemption policy, redemptions, adjustments,
reconciliation). The screens are `frontend/src/features/referral-points`
(staff page `/admin/affiliates`, the Earn page body and the checkout box shared
by the mini app, the web shop and Telegram). The old `modules/affiliates` is
removed (Phase 8).

**Migrations (additive: new tables only, nothing existing is altered):**

| Migration | Tables |
|---|---|
| `20261105090000_referral_affiliates` | `ReferralAffiliate`, `OrderReferral`, `ReferralRuleSetVersion` |
| `20261105100000_points_rewards` | `PointsWallet`, `PointsTransaction`, `PointsRedemption`, `PointsConfigurationVersion` |
| `20261105110000_referral_commissions` | `ReferralCommission` |

The SQL was written by hand in Prisma's naming conventions (`prisma migrate
diff` against an empty database produces no output in this Prisma 7 setup).
They are applied by the end-to-end test to a fresh database, and `prisma
migrate diff` between that database and `schema.prisma` is empty.
`npm run db:setup` applies them to the development database.

**API (v1)** – staff: `GET/PUT /referrals/rules`, `GET/POST /referrals/affiliates`,
`GET /referrals/affiliates/{id}`, `POST /referrals/affiliates/{id}/status`,
`GET /points/overview`, `GET /points/config/history`, `PUT /points/config`,
`GET /points/wallets`, `GET /points/transactions`, `POST /points/adjustments`,
`POST /points/reconciliation`, `GET /referrals/overview`, `GET /referrals/orders`.
Customer (mini-app): `GET /referrals/me`, `GET /referrals/me/orders`,
`POST /referrals/me/register`, `POST /referrals/validate-code`, `GET /points/me`.
Checkout: `POST /api/bnpl/orders` accepts an optional `referralCode`, and
optional `redeemPoints` with a `requestId`; `POST /api/bnpl/quote` returns the
customer's points and the price after them; `PUT /api/bnpl/orders` takes the
`deliveryCode` of an order paid entirely with points (see
[04-checkout-redemption.md](04-checkout-redemption.md)). Without these fields,
orders are placed exactly as before. `contracts/openapi.json` and the
frontend's `contract.gen.ts` are regenerated: 33 new paths (web shop and
Telegram ones in [07-release.md](07-release.md#1-earn-on-every-channel)), the
13 paths of the old program removed, the descriptions of `bnpl/quote` and
`bnpl/orders` changed.

**Approvals:** `ReferralRuleSet` (permission `affiliates`), `PointsConfiguration`
and `PointsAdjustment` (new permission module `points`).

**Jobs** (on every backend where `JOBS_ENABLED` is on, the default; nothing
else to set since 2026-11-19): `gebeya:referral-earnings` (5 min),
`gebeya:points-redemptions` (5 min), `gebeya:points-reconciliation` (daily).
With several backends, the Redis lock runs each once per interval.

**Switching it on:** see the checklist in [07-release.md](07-release.md#5-deployment-checklist)
and the walkthrough in [06-testing.md](06-testing.md#2-walkthrough-by-hand-development-machine).
In short: apply the migrations; give roles the `affiliates` and `points` flags; submit and approve earning rules with `enabled: true`
(referral codes) and points settings with `redemptionEnabled: true` (points at
checkout); keep `JOBS_ENABLED` on (the redemption job must run while
redemption is on). Neither codes nor points are accepted at checkout before
their first approved settings.

**2026-11-19:** staff Reports say what a referred order still waits for
(delivery, the payment, the loan disbursement, or only the earnings run), the
Overview warns when paid orders aren't being processed, and **Process now**
runs the earnings on demand. Then the jobs were found not running on the test
server: they needed `referral-points` in `GEBEYA_JOBS`, which its
`backend/.env` didn't have. They now run without it, and the Overview
(and Reports, when it isn't running) shows the earnings job on the server:
when it last ran, or that it is off, failing or hung (see
[07-release.md](07-release.md#referred-orders-that-stay-waiting-2026-11-19)).

**Tests (2026-11-19):** backend `npx vitest run`: 123 files, 1,137 tests
pass. End to end on SQL Server
(`npm run test:e2e:local -- test/referral-points.e2e-spec.ts`): 15 of 15,
across all three channels, Buy now and orders placed at the same moment.
Frontend `npx vitest run`: 95 files, 1,894 tests pass. Backend and frontend
typechecks, lint (no errors), `api:check`, `contract:check` and
`project:check` pass. The web shop, Telegram and the mini app were also
walked through in a browser against the e2e database (see
[07-release.md](07-release.md#1-earn-on-every-channel)). The built backend,
started with `GEBEYA_JOBS` empty, ran the three jobs by itself a minute
after start.

**2026-11-18:** Buy now takes points and a referral code; the web shop shows
Earn in its header, tab bar and footer once the program runs; sharing a code
words the message and link for each channel; the Telegram bot has `/earn`;
order pages' lines add up with the points row; and orders placed at the same
moment no longer deadlock on SQL Server (all channels). See
[07-release.md](07-release.md).

**On SQL Server:** the end-to-end test covers the Prisma stores' SQL (row
locks under two simultaneous orders, unique indexes, the raw reconciliation
and report queries), and the database built by the migrations matches
`schema.prisma` exactly.
