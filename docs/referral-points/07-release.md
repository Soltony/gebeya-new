# Phase 8: all channels, retirement of the old program, security, release

## 1. Earn on every channel

The program now works the same in the three places customers shop. The
customer is their phone number, so **one wallet and one referral code** serve
all three: points earned from a web shop referral can be spent in the mini
app, and so on.

| | Super-app mini app | Web shop (`/store`) | Telegram Mini App (`/tg`) |
|---|---|---|---|
| Earn page | `/earn`, Earn chip in the headers | **Earn** in the header and the phone tab bar, **Points & referrals** in the footer and the account menu (`/store/earn`) | **Earn** tab (`/tg/earn`); the bot's `/earn` |
| Get a code, see points and history, referred orders | ✓ | ✓ | ✓ |
| Share a code | the NIB app message | the web shop message and its link | Telegram's share sheet, with the Mini App's link |
| Referral code at checkout | pay on delivery and pay later | checkout (one shop's order) and **Buy now** | item order sheet |
| Points at checkout | pay on delivery and pay later | checkout (one shop's order) and **Buy now** | item order sheet |
| Paid entirely with points | delivery code (SMS) | delivery code on the order page | delivery code on the order screen |
| Cancel gives points back | ✓ | ✓ | ✓ |

The web shop shows its way to Earn only once the program runs (codes accepted
or points spendable at checkout, from `GET /storefront/earn/program`, which
needs no sign-in), or while a signed-in shopper still has points; a red dot
marks points to spend. Before the program is switched on, the shop looks as
it did.

**Buy now** (added to the web shop after Phase 8) takes points and a code the
same way: the points come off what is paid now, or on delivery. Points that
pay for all of it make a `POINTS` order: nothing is paid now (the order is not
`prepaid`), and the delivery is confirmed with the code. On the order pages
(web and Telegram), each line shows its amount before points, so the lines,
less the *Loyalty points* row, make the total.

**Copy and Share confirm** on the button itself (✓ *Copied* for 2.5 seconds,
read out to screen readers) and with a toast: the web shop and Telegram use
the application's toasts (the NIB app's are mounted only in the mini app,
so until 2026-11-18 copying on the web shop and Telegram showed nothing), and
Telegram adds a haptic tap.

**The Telegram bot:** `/earn` (or `/points`) answers with the points, their
value and the referral code (or why there is none yet), with a button to the
Earn tab; `/help` lists it; `t.me/<bot>?start=earn` (or `?startapp=earn`)
opens the Earn tab. A customer whose phone isn't linked is asked to share it
first.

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
Added on 2026-11-18: `GET /storefront/earn/program` (public: `{ open,
redemptionEnabled }`), and `GET /tg/me` returns `shareLink` (the Mini App's
link, null until `TELEGRAM_BOT_USERNAME` is set).

### Referred orders that stay "Waiting" (2026-11-19)

A referred order earns once it is **delivered** and its **money is
confirmed**: a completed direct payment (NIB USSD push or YagoutPay, "Paid
online" on the merchant's screen), or, for Buy Now Pay Later, a **successful
disbursement of its loan to the merchant**. The `gebeya:referral-earnings` job
checks every 5 minutes; nothing else gives the points, apart from staff's
*Process now*. A pay-later order also waits while its CBS disbursement is
pending or has failed, which is common on test servers.

**What happened on the test server.** Until this change the referral and
points jobs ran only on a backend with `referral-points` in `GEBEYA_JOBS`. The
test server's backend settings (its `backend/.env`) didn't have it, so its
backend never ran them:
delivered, paid orders stayed *Waiting*, and *Process now* earned them at once.
The points spent at checkout on orders the payment callbacks delivered also
stayed held (the redemption job never ran), and the daily reconciliation
didn't run.

**Now the jobs need no setting.** They are registered on every backend and run
wherever background jobs are on (`JOBS_ENABLED`, true unless set to false);
with several backends, the scheduler's Redis lock runs each once per
interval, and every step is idempotent. `referral-points` in `GEBEYA_JOBS` is
accepted and changes nothing. After the deploy, the first runs (a minute after
the backend starts) settle what waited: the qualifying orders earn, held
points of delivered orders are redeemed, those of cancelled orders are given
back.

Running them showed one more fault, fixed with it: a job run's correlation id
(`job-<name>-<uuid>`) was 69 characters for `gebeya:points-reconciliation`,
and `audit_logs.correlation_id` holds 64, so the reconciliation's audit record
failed to save ("String or binary data would be truncated"). A long job name
now gets a shorter random part (`core/infrastructure/scheduling/kv-job-scheduler.ts`);
this also covers `gebeya:nib-push-reconcile` and `gebeya:provider-distribution`
where they run.

To see and fix this from the staff screens:

- **Overview** shows the earnings job on the server that answered, in the
  *Referral program* card: *runs every 5 minutes · last run 3 minutes ago*,
  or that it is **off** (background jobs switched off: `JOBS_ENABLED=false`),
  **failed** (with the error; it tries again every 5 minutes) or **hangs** (a
  run more than 15 minutes overdue: restart the backend). The same states are
  under *Security & compliance → Background jobs*.
- **Reports** says what each waiting order waits for: *Waiting for delivery*,
  *waiting for the payment to be confirmed*, *waiting for the loan to be
  disbursed*, *the loan disbursement failed* (red), or **Ready: earns at the
  next earnings run** (amber). Where the job isn't running, it says so instead
  (red), with the job's state above the table. The Excel export has the reason
  in its column.
- **Overview** also warns when delivered and paid referred orders have waited
  more than 15 minutes, and says why from the job's state (off, failing,
  hung, or running but these orders fail: the backend log has the error).
- **Process now** (Overview warning and Reports; `affiliates:update`) runs the
  earnings at once, on the server that answers, whether or not the job runs
  there (`POST /referrals/earnings/run`, audited as `REFERRAL_EARNINGS_RUN`).
  It is safe next to the job: every step is idempotent. The job is still
  needed for the return window to release pending points.

### Orders placed at the same moment (fixed 2026-11-18)

Placing an order inserts its lines and then reads them back for its stock, in
one transaction. That read filtered `OrderItem` on `orderId` and
`stockTracked`, which SQL Server answers by scanning the table while it is
small (a new database, the e2e one). Two orders placed at the same moment,
by any customers on any channel, then waited on each other's new lines: a
deadlock. SQL Server takes up to 5 seconds to notice; one order failed with
*The resource was modified by someone else* (409) and the other often ran out
of Prisma's 5-second transaction time (500). The e2e test of two orders on the
same points had been passing because the deadlock's 409 looked like the
expected refusal.

Now the lines are found through the `orderId` index (their ids) and then by
id, the mini app reads the placed order back after the transaction, and the
placement transaction (`marketplace/infrastructure/order-transaction.ts`, all
three channels) runs again when SQL Server picks it as a deadlock victim, with
20 seconds to complete. The e2e test now checks that the refused order is
refused for its points (`CONFLICT`, not `CONCURRENCY_CONFLICT`), within 4.5
seconds, and that orders of different customers on every channel, and four
orders for an item with 2 in stock, go through together without one.
Turning on `READ_COMMITTED_SNAPSHOT` on the database would also stop readers
waiting on writers; it is a database setting, left to the DBA.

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
[06-testing.md](06-testing.md)): 15 of 15 against SQL Server (2026-11-18; 11
of 11 on 2026-11-06, see *Orders placed at the same moment* above).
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
3. **Jobs:** nothing to set: they run wherever `JOBS_ENABLED` is on (the
   default; never `false` on every backend, the redemption job is required
   while points can be spent). With several backends, Redis makes each run
   happen once.
4. **Permissions:** give the staff roles that run the program `affiliates`
   and `points` (and `approvals` to the checkers). New databases get them
   from the seed; existing roles need them added in Access Control.
5. **Switch on:** approve earning rules (`enabled`) and points settings
   (`redemptionEnabled`). Until then nothing changes for customers: codes and
   points are refused, and every checkout works as before.
6. **Remove** the old `AFFILIATE_*` settings from the environment (optional;
   ignored).
7. **Telegram:** in BotFather, add `earn - Your points and referral code` to
   the bot's command list (optional: `/earn` works without it).
8. **Check** after release: Referrals & points → Overview (the *Referral
   program* card says *Earnings job: runs every 5 minutes · last run …* a
   minute after the backend starts); Points & rewards → Run reconciliation.

**Rollback:** turn the program off by approving rules with codes off and
settings with redemption off; open redemptions settle normally. The code can
be rolled back too: the new tables are unused by older code.
