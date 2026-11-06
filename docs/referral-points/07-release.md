# Phase 8: all channels, retirement of the old program, security, release

## 1. Earn on every channel

The program now works the same in the three places customers shop. The
customer is their phone number, so **one wallet and one referral code** serve
all three: points earned from a web shop referral can be spent in the mini
app, and so on.

| | Super-app mini app | Web shop (`/store`) | Telegram Mini App (`/tg`) |
|---|---|---|---|
| Earn page | `/earn`, Earn chip in the headers | account menu → **Points & referrals** (`/store/earn`) | **Earn** tab (`/tg/earn`) |
| Get a code, see points and history, referred orders | ✓ | ✓ | ✓ |
| Referral code at checkout | pay on delivery and pay later | checkout (one shop's order) | item order sheet |
| Points at checkout | pay on delivery and pay later | checkout (one shop's order) | item order sheet |
| Paid entirely with points | delivery code (SMS) | delivery code on the order page | delivery code on the order screen |
| Cancel gives points back | ✓ | ✓ | ✓ |

The web shop places one order per shop; points and a code apply when the cart
is from **one shop** (the checkout says so otherwise). NIB USSD Push and
YagoutPay charge what is left after points (they already charge
`Order.totalAmount`); an order paid entirely with points can't be paid; it is
confirmed with the code.

New endpoints: `POST /storefront/orders/customer-quote`,
`POST /storefront/orders/{id}/delivery-code|confirm-delivery`,
`GET /storefront/earn`, `…/earn/points`, `…/earn/orders`,
`POST …/earn/register`, `…/earn/validate-code`; the same under `/tg/`
(`/tg/orders/{id}/delivery-code|confirm-delivery`, `/tg/earn…`).
`POST /storefront/orders` and `/tg/orders` accept `referralCode`,
`redeemPoints` and `requestId`; `/tg/orders/quote` accepts `redeemPoints`.

## 2. The old affiliate program is removed (code only)

Removed: the backend module `modules/affiliates` (programs, commissions, cash
payouts, the Affiliate Program account, CBS points transfers, its jobs and its
13 API paths), its screens and BFF routes, its settings
(`AFFILIATE_JOB_INTERVAL_MINUTES`, `AFFILIATE_PAYOUT_URL`,
`AFFILIATE_PAYOUT_PROVIDER_ID`, `AFFILIATE_PAYOUT_SMS`: no longer read; left
in a `.env` they are ignored) and the `affiliate-service` job.

**Kept on purpose:**

- **Its tables** (`Affiliate*`) and their Prisma models. The database is shared
  with the original Gebeya application, whose deployed code has these tables'
  migrations; dropping them needs the confirmation asked for in
  [01-assessment.md §1](01-assessment.md#1-database) (production use of the
  tables, and the original application no longer using them). A drop
  migration can then be written in a separate change.
- Points orders the old program created (`paymentType = POINTS` without
  loyalty points; test data only) can no longer be confirmed: they can be
  cancelled.
- Approvals still names the old change types (`AffiliateProgram`…) in its
  permission map; with no handler, such a change waiting from tests should be
  rejected.

## 3. End-to-end verification

`npm run test:e2e:local -- test/referral-points.e2e-spec.ts` (see
[06-testing.md](06-testing.md)): 11 of 11 against SQL Server, twice in a row.
The database built by the migrations matches `schema.prisma` exactly
(`prisma migrate diff` empty), which also checks the three hand-written
migrations.

## 4. Security review

| Area | Finding |
|---|---|
| Who is the customer | Always the session: borrower token (mini app), shopper session (web, phone verified by code), linked Telegram user (initData; the development bypass is refused in production). No endpoint takes a customer id from the request body. |
| Other people's data | Order endpoints check the order's phone and channel; a customer's referred orders carry no buyer details; staff endpoints need `affiliates` / `points` permissions. |
| Spending points twice | Wallet row lock, guards, unique request id per redemption and per order, unique ledger keys; verified by two simultaneous orders on SQL Server. A request id of another customer is refused. |
| Amounts | Computed on the server (pricing, points as the last discount, BNPL amount checked); whole cents and points with floor rounding; reconciliation daily. |
| Approvals | Rules, rate and policy, and adjustments apply only after a different person approves (verified). |
| Self-referral | Refused across every phone linked to the customer. |
| Guessing codes | Code checks: 5 failures in 15 minutes lock for a minute, per customer, all channels (in-memory per server instance, like the other limits). Order placement is rate-limited on web and Telegram. A guessed code gains the guesser nothing. |
| Delivery codes | 6 digits, 5 minutes, sent to the order's own phone; used inside the delivery transaction, so a code works once. |
| Development bypasses | SMS codes on screen, mini app and Telegram without their apps: each refused when `NODE_ENV=production`. |
| Secrets and logs | No secrets added; adjustment notes are not shown to customers. |

No blocking findings. Known limits: the code-check limiter is per server
instance (as elsewhere in the application); merchants can still mark an
**unpaid** direct order *without* points delivered (R1, unchanged).

## 5. Deployment checklist

1. **Migrations** (`prisma migrate deploy`, or the migrate container): three
   new migrations, new tables only. Take the usual backup first.
2. **Shared database:** the original Gebeya application sees three migrations
   it doesn't know. `migrate deploy` there is unaffected; `migrate dev` would
   propose a reset — never accept it.
3. **Jobs:** add `referral-points` to `GEBEYA_JOBS` on **one** instance
   (`JOBS_ENABLED=true`). Required while points can be spent (it redeems orders
   that the payment callbacks deliver).
4. **Permissions:** give the staff roles that run the program `affiliates`
   and `points` (and `approvals` to the checkers). New databases get them
   from the seed; existing roles need them added in Access Control.
5. **Switch on:** approve earning rules (`enabled`) and points settings
   (`redemptionEnabled`). Until then nothing changes for customers: codes and
   points are refused, and every checkout works as before.
6. **Remove** the old `AFFILIATE_*` settings from the environment (optional;
   ignored).
7. **Check** after release: Referrals & points → Overview; Points & rewards
   → Run reconciliation.

**Rollback:** turn the program off by approving rules with codes off and
settings with redemption off; open redemptions settle normally. The code can
be rolled back too: the new tables are unused by older code.
