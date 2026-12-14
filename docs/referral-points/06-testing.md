# Testing the referral program and Points & Rewards

Two ways to test: the **automated tests** (one command each) and a
**walkthrough by hand** in the browser on a development machine.

## 1. Automated tests

| What | Command (from `backend/` or `frontend/`) | Covers |
|---|---|---|
| Backend unit tests | `backend: npx vitest run` | rules, rounding, ledger, redemption, earning, every route's points and code steps, web shop and Telegram checkout |
| **End to end, real SQL Server** | `backend: npm run test:e2e:local -- test/referral-points.e2e-spec.ts` | the whole journey over HTTP on all three channels (below) |
| Frontend tests | `frontend: npx vitest run` | BFF routes, the admin page, the checkout box |

### The end-to-end test

`npm run test:e2e:local` runs against **a separate database on the same
server**: the `DATABASE_URL` of `backend/.env` with `_e2e` added to the
database name (e.g. `BNPLDB_e2e`). It creates it the first time, applies every
migration and loads the seed. Your own database is never touched. It turns on
the development bypasses it needs for that run only (SMS codes returned on
screen, the mini app and Telegram without their apps), and switches the
background jobs off (`JOBS_ENABLED=false`): the test runs them itself, when
it checks their effect.

What it checks, in order:

1. Earning rules and points settings apply only after **a second staff
   member approves** them (the maker can't approve their own).
2. A web shop customer gets a **referral code**; their own code is refused.
3. Another customer orders **with the code**; once the order is paid and
   delivered, staff Reports show it *ready for the earnings run* and the
   earnings job's state; the referral and points jobs are registered although
   `GEBEYA_JOBS` is empty; **Process now** (`POST /referrals/earnings/run`)
   gives the affiliate **100 points** (10 per 100 ETB paid), pending for the
   return window (0 days in the test), then the job makes them available.
4. A **manual adjustment** adds points only after approval.
5. **Partial redemption**: the quote and the order take 500 points (50 ETB)
   off last; the same request id again returns the same order; cancelling
   gives the points back.
6. **Two orders at once** on the same points: exactly one goes through, the
   other is refused for its points (`CONFLICT`, never a deadlock's
   `CONCURRENCY_CONFLICT`), within 4.5 seconds.
7. An order **paid entirely with points** is `POINTS`, can't be paid, and is
   completed with the **SMS delivery code**; the points are spent.
8. **Discount Settlements** owes the merchant the 1,000 ETB of points.
9. Staff overview and report; **reconciliation** finds no difference; the
   affiliate's own list shows the order without the buyer's phone.
10. **Telegram**: the buyer's Telegram account sees the same program and
    orders with the code.
11. **Public program status**: `GET /storefront/earn/program` answers
    anyone that codes and points are on.
12. **Buy now** (web, `payNow`) with a code and 2,000 points: prepaid, 800 ETB
    paid now, the code recorded; with points for all of it: `POINTS`, not
    prepaid, and it can't be paid (skipped when no online payment is set up).
13. **Telegram points**: a quote with points, an order with part of them
    (given back on cancelling), an order paid entirely with points completed
    with the delivery code; reconciliation still finds no difference.
14. **Mini app**: the affiliate sees the same wallet (100 points, 10,000
    spent) and the quote offers them.
15. **Orders at the same moment** of different customers on the web shop,
    Telegram and the mini app all go through; four orders for an item with 2
    in stock place exactly two; no deadlock (within 4.5 seconds).

Last run (2026-11-19): 15 of 15 passed. The migrated database also matches
`schema.prisma` exactly (`prisma migrate diff` against it is empty).

The other API test files (`npm run test:e2e:local` without a file) don't all
pass: `auth-account`, `platform`, `users-roles-approvals`,
`staff-administration`, `cli` and one test of `app` sign in as the framework's
demo accounts (`admin`, `useradmin`, …) by user name. This application signs
staff in by phone number and its seed creates none of those accounts, so those
tests fail the same way on the code before this work; they need rewriting
for this application.

## 2. Walkthrough by hand (development machine)

### 2.1 Settings (once)

`backend/.env` (development only; never in production):

```
ALLOW_SMS_BYPASS=true            # codes are shown on screen instead of texted
JOBS_ENABLED=true                # the default: runs the earning and redemption jobs (every 5 minutes)
ALLOW_MINIAPP_BYPASS=true        # the mini app without the super app…
DEV_BORROWER_ID=251911000001     # …signed in as this customer
TELEGRAM_DEV_BYPASS_USER_ID=900000001   # /tg without Telegram
```

`frontend/.env.local`: `ALLOW_MINIAPP_BYPASS=true`.

Then:

```
cd backend
npm run db:setup        # applies the 3 new migrations (new tables only)
npm run start:dev
cd ../frontend
npm run dev             # http://localhost:3000
```

`BNPLDB` is shared with the original Gebeya application. The migrations only
add tables. If someone runs `prisma migrate dev` from the original application
against this database, Prisma will report the 3 migrations it doesn't know
and offer to reset the database: **don't accept**.

### 2.2 Test data (SQL, in SSMS or Azure Data Studio, on `BNPLDB`)

Use your own test phone numbers (the `2519…` form). Customer A is the
affiliate, B the buyer.

```sql
-- A needs a bank account linked to the phone to get a referral code.
INSERT INTO [dbo].[PhoneAccount] (id, phoneNumber, accountNumber, customerName, isActive, updatedAt)
VALUES (CONVERT(NVARCHAR(36), NEWID()), '251911000001', '1000000000001', 'Test Affiliate', 1, SYSUTCDATETIME());
```

You also need an **active merchant** with an item sold directly (selling option
*Direct only* or *Both*), for example 1,000 ETB. Create it with the usual
merchant screens if you have none.

### 2.3 Staff: switch the program on

You need **two staff users** with the `affiliates`, `points` and `approvals`
permissions (Access Control → Roles: tick *affiliates* and *points*:
create/read/update). The seeded *Super Admin* and *Approver* roles have them
on a new database; existing roles need them added.

1. User 1: **Loans & repayments → Referrals & points → Earning rules →
   Change rules**: *Accept referral codes* on, *Points for every 100 ETB* =
   10, *Return window* = 0 days (for testing), → **Send for approval**.
2. User 2: **Approvals** → open the *ReferralRuleSet* change → the *What
   changes* card lists it → **Approve**.
3. User 1: **Points & rewards → Change settings**: 10 points = 1 ETB,
   *Customers can pay with points* on, fewest points 100, most 100 % → send;
   user 2 approves.
4. Back on **Overview**: *Accepting codes* and *Points accepted at checkout*.

### 2.4 Web shop: earn

1. Browser 1, http://localhost:3000/store → **Sign in** with A's phone (the
   code is filled in) → account menu → **Points & referrals** → **Get my
   code**. Note the code.
2. Browser 2 (private window), sign in with B's phone → add the item →
   **Checkout** → *Have a referral code?* → type A's code → **Apply** (shows
   A's name) → **Place order**. Copy the order id from the address bar
   (`/store/orders/<id>`).
3. Mark B's order paid and delivered (what the NIB USSD push or YagoutPay does
   when B pays):

```sql
DECLARE @order NVARCHAR(50) = '<order id>';
INSERT INTO [dbo].[DirectPendingPayment]
  (id, transactionId, orderId, borrowerId, merchantId, amount, status, method, completedAt, updatedAt)
SELECT CONVERT(NVARCHAR(36), NEWID()), CONVERT(NVARCHAR(36), NEWID()), id, borrowerId, merchantId,
       totalAmount, 'COMPLETED', 'USSD_PUSH', SYSUTCDATETIME(), SYSUTCDATETIME()
FROM [dbo].[Order] WHERE id = @order;
UPDATE [dbo].[Order] SET status = 'DELIVERED', updatedAt = SYSUTCDATETIME() WHERE id = @order;
```

4. Wait for the job (up to 5 minutes, twice: pending, then available), or
   staff **Referrals & points → Reports → Process now**, or from `backend/`:
   `npm run cli -- jobs:run gebeya:referral-earnings --reason "testing"` (twice).
   Reports says what a referred order still waits for. The Overview's
   *Referral program* card says whether the earnings job runs on the server
   (*runs every 5 minutes · last run …*) or why not: off, failing (with the
   error) or hung (see
   [07-release.md](07-release.md#referred-orders-that-stay-waiting-2026-11-19)).
5. Browser 1, **Points & referrals**: **100 points** available (1,000 ETB × 10
   per 100 ETB); *Orders with your code* shows the order as *Earned*, without
   B's phone. Staff **Reports** shows it with the buyer and the points.
6. Once the program is on, the shop shows **Earn** in the header (larger
   screens) and as a fifth tab on phones, and *Points & referrals* in the
   footer, even signed out. **Share** on the Earn page sends *Shop on Gebeya
   and enter my code … when you place your order.* with the shop's link.

### 2.5 Spend points

1. Staff user 1: **Points & rewards → Adjust points** → A's phone, add 10,000,
   reason → user 2 approves in **Approvals**. A now has 10,100.
2. Browser 1: add the item → **Checkout** → **Use my points** → slide to 500
   → the summary shows *Loyalty points −50.00 ETB* and 950.00 to pay → **Place
   order**. The order page shows the points line; A's points: 9,600 available,
   500 held.
3. **Cancel order** → the 500 points are back.
4. Order again with **Use the most** (10,000 points = 1,000 ETB): nothing to
   pay; the order page shows **Paid with your points** → **Text me the
   delivery code** (filled in for you) → **Confirm delivery** → *Delivery
   confirmed*. A: 100 available, 10,000 spent.
5. Staff **Discount settlements**: a **Loyalty points** discount of 1,000 ETB
   is *Due* to the merchant. Merchant Orders shows *Loyalty points −1,000* and
   🟠 *Bank owes you 1,000.00 ETB · Due*; the merchant dashboard shows the
   order value and the points apart from revenue, and *From the bank: 1,000
   still to come · 0 paid*. Prepare, approve and record the payment of that
   settlement: the label moves to *awaiting approval*, *approved*, then 🟢
   *Bank paid you* with the date and the bank's reference.
6. **Points & rewards → Run reconciliation**: *Everything agrees*.
7. **Buy now**: on the item, **Buy now** → *Use my points* and *Have a
   referral code?* are under the phone number. With points, *Loyalty points*
   and *To pay* show below them, and the button reads *Pay …* or *Place order
   · …* with what is left. Points that pay for everything hide *Pay now / Pay
   on delivery*, explain the delivery code, and the button reads *Place order
   · paid with points*. The order page lists the item at its price before
   points, then *Loyalty points −…*, then the total.

### 2.6 Telegram (without Telegram)

1. Open http://localhost:3000/tg once (creates the dev Telegram user), then link
   it to B:

```sql
UPDATE [dbo].[TelegramUser] SET borrowerId = '251911000002', phoneLinkedAt = SYSUTCDATETIME()
WHERE telegramUserId = '900000001';
```

2. Reload → **Earn** tab: B's points and code page. Open the item → *Have a
   referral code?* → A's code → **Order** → the order carries the code (staff
   **Reports**). With points, the order screen shows the points line, and a
   points-only order shows *Text me the delivery code* instead of *Pay*.
3. Inside Telegram (a real bot only): **Share** on the Earn tab opens
   Telegram's share sheet with the Mini App's link (needs
   `TELEGRAM_BOT_USERNAME`); the bot answers `/earn` with the points and the
   code, and a button to the Earn tab.

### 2.7 Mini app (without the super app)

http://localhost:3000/loan opens as `DEV_BORROWER_ID` (A): the **Earn** chip
→ the same wallet and code as on the web shop. On an item: **Pay on
delivery** → the sheet has *Use my points* and *Have a referral code?*; **Pay
later** → step 3 has the same box, and the loan calculator finances the
amount after points (refused below the product's minimum loan).

### 2.8 Things to try that must be refused

| Try | Expected |
|---|---|
| A uses their own code | *You can't use your own referral code.* |
| A wrong code 5 times | a one-minute lock (*Too many attempts*) |
| More points than A has, or fewer than the minimum | the message under the slider; the order button stays disabled |
| Pay later with points leaving less than the product's minimum loan | *…below this product's minimum loan…* |
| Staff user 1 approves their own change | refused |
| A merchant marks a direct order with points delivered before it's paid | refused |
| Reopen a cancelled order that used points | refused |
