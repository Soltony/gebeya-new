# Gebeya on AppCore — migration notes

This folder is the Nibtera Gebeya BNPL application rebuilt on the **AppCore**
framework (NestJS backend + Next.js BFF frontend). The original application
(`../gebeya`) is unchanged. Both work on the **same SQL Server database**.

## Decisions

| Topic | Decision | Why |
|---|---|---|
| Database | SQL Server (Prisma 7 + `@prisma/adapter-mssql`), not AppCore's PostgreSQL | Production data (BNPLDB) lives in SQL Server; no data migration |
| Gebeya tables | Kept **exactly** (same names, columns, relations); Gebeya's 8 migrations copied byte for byte | The new backend runs on the existing database; `prisma migrate deploy` applies only what is new |
| AppCore tables | Added by one additive migration `20261027000000_appcore_framework` (snake_case tables) | Nothing existing is changed or dropped |
| Identity | AppCore's users/roles modules persist into Gebeya's `User` and `Role` tables (new nullable/defaulted columns only) | One identity store; the original app keeps working on the same rows |
| Sign-in name | The phone number (as in Gebeya) | Existing accounts sign in unchanged |
| Password hashes | bcrypt (Gebeya) and Argon2id are both verified; new hashes use `PASSWORD_HASH_ALGORITHM` (default `bcrypt`) | The original app can still verify passwords set by the new one |
| Permissions | Gebeya's `Role.permissions` JSON (`{module:{read:true}}`) ⇄ AppCore codes (`module:read`), 1:1 | Existing roles keep their meaning |
| Super user | Role "Super Admin" = code `SUPER_ADMIN` = permission `*` | Gebeya bypassed checks for that role name |
| Roles per user | Exactly one (Gebeya rule) | `User.roleId` |
| Maker–checker | Gebeya's `PendingChange` workflow ported as the `change-requests` module (one handler per entity type, registered by the owning module). AppCore approvals stay available; `APPROVAL_ACTIONS=none` by default | 20 entity types, existing pending rows, screens depend on the payload format |
| Audit | New records go to AppCore's hash-chained `audit_logs`; the original `AuditLog` table is copied into it once (`audit:import-history`, see "Audit Logs merged…"). Until then every read (reversal markers, repayment trails) spans both tables (`AuditLogFacade`, `PrismaBusinessAuditReader`); afterwards only the chain | Tamper evidence; history and idempotency markers preserved |
| Staff sessions | AppCore KV sessions (Redis in production). `SESSION_MAX_CONCURRENT=1` reproduces Gebeya's single session per user | |
| Borrower sessions | `borrower-auth` module: the super-app token is validated with `TOKEN_VALIDATION_API_URL`, the phone becomes the borrower id, a KV session with only the `BORROWER` role is issued. The super-app token stays server-side (`BorrowerCredentialVault`). Borrower sessions reach `@BorrowerAccess()` endpoints only; staff sessions never reach them | Replaces the signed `session` cookie that carried the token to the browser |
| Security defaults | `PASSWORD_MIN_LENGTH=8`, `PASSWORD_HISTORY_COUNT=0`, `PASSWORD_MAX_AGE_DAYS=0`, as Gebeya | Same behaviour; AppCore's stricter policies are one env change away |
| External callbacks | Public URLs stay the same (`/api/payment-callback`, `/api/nib-push/callback`, `/api/telegram/webhook`, `/api/cbs/notifications/credit`, `/api/ussd/*`, …): the BFF relays them unchanged to backend integration endpoints, which answer the original status and body (no envelope) | Banks and partners keep their registered URLs and contracts |

## How the business logic moved

Gebeya's business logic lived in ~100 Next.js route handlers and server
actions — large transaction scripts mixing Prisma, ledger postings and HTTP.
They were moved **verbatim** so that behaviour is identical:

- `backend/src/modules/<area>/infrastructure/scripts/*.route.ts|*.script.ts` —
  each original file wrapped in a factory `fooRoute(deps: ScriptDeps)`. The code
  inside is the original; only imports were rewritten. `ScriptDeps`
  (`gebeya-core/infrastructure/script-deps.ts`) supplies what the original took
  from module singletons: `prisma`, `createAuditLog` (→ hash-chained audit),
  `getAsOfDate` (→ `BusinessClock`), `sendSms` (→ `SMS_SENDER`), `env`
  (validated settings under their original names), a bounded `fetch`, and the
  session helpers (`getUserFromSession`, `requireMiniAppAuthContext`, …)
  answered from the AppCore request principal.
- Route handlers read a standard web `Request` and answer a `NextResponse`
  (`gebeya-core/application/handler-response.ts`). Controllers build the request
  from the HTTP call (`route-script.adapter.ts`) and turn the answer into the
  AppCore envelope, an AppCore error with the original status and message, a
  file download DTO, or — for integrations — the raw status and body.
- Each module exposes the handlers through an application port
  (`*_HANDLERS`), implemented in infrastructure; controllers add the AppCore
  guards (`@RequireAnyPermission` mirroring the inline checks, `@BorrowerAccess`,
  `@Public` for integrations). The handlers keep their own finer checks
  (provider / branch / merchant scoping, no privilege escalation).
- Pure libraries (loan calculator, repayment due, accrual maths, manual
  repayment rules, pricing, payment status vocabularies, …) went to `domain/`.
- Gebeya's unit tests moved with the code (`*.spec.ts`), driven through
  `fakeScriptDeps()` instead of module mocks.
- Gebeya built with TypeScript errors ignored; the moved code compiles under
  the strict backend config with type-only fixes (`!` on checked indexes,
  casts). Real defects found that way are listed below.

The worker's tasks (`gebeya/src/worker.ts`) run in the backend through the
AppCore job scheduler (single instance via a KV lock) when listed in
`GEBEYA_JOBS`: `interest-accrual`, `penalty-accrual`, `npl`,
`provider-distribution`, `cbs-npl-upload`, `cbs-npl-retry`,
`nib-push-reconcile`, `telegram-bot` (long polling, `TELEGRAM_UPDATE_MODE=polling`).
The referral program's, Points & Rewards' and YagoutPay's jobs, which the
original application doesn't have, run without being listed (wherever
`JOBS_ENABLED` is on).

## How the screens moved (frontend)

The UI follows AppCore's frontend structure: thin route files under `app/`,
screens and their BFF routes in `features/<area>/`, the shell, navigation,
sign-in, sessions, CSRF and the envelope from AppCore.

- **Screens.** Gebeya's ~130 UI files (pages, client components, hooks, pure
  libraries) were moved with a converter: same code, imports remapped, Tailwind 3
  class names that Tailwind 4 renamed (`flex-grow`, `-[--x]`) rewritten. Each
  file starts with a `Moved from gebeya/src/...` note. They live in
  `features/<area>/components/` (access-control, loans, change-requests,
  business-audit, organization, marketplace, reports, lending-config, scoring,
  repayments, cbs-npl, borrowers, reversals, sms, borrower-portal, telegram),
  their shadcn/ui kit in `shared/shadcn/`, and the libraries they share
  (types, loan calculator, repayment rules, `useToast`, `useAuth`,
  `usePermissions`) in `shared/gebeya/`. `globals.css` maps the kit's tokens
  (`card`, `accent`, `destructive`, `sidebar-*`, `shop`) onto AppCore's palette.
  Type-only fixes for the strict TypeScript config are kept as reviewable
  find/replace pairs with the converter (scratch tooling, not shipped).
- **Data loading.** The moved screens keep calling `fetch('/api/...')`, now
  `bffFetch` (`infrastructure/api/bff-fetch.ts`): it adds the CSRF token and
  correlation id and hands the screen the body it always read (the envelope's
  `data`, or `{ error, message, code, ...details }` with the same status).
  **Deliberate deviation:** new AppCore screens call TanStack Query hooks
  instead; rewriting 40,000 lines of screens into hooks would have changed every
  flow, so the moved screens keep their own loading and are linted with a
  narrower rule set (`MOVED_FROM_GEBEYA` in `eslint.config.mjs`).
- **Server pages.** Pages that queried Prisma now ask the backend endpoint that
  took over the query (`features/gebeya-core/api/page-data.ts`); dates are
  revived where the screens had Prisma `Date`s.
- **BFF routes.** Every `/api/...` URL the screens call exists again under
  `app/api/` (115 route files), forwarding to the backend endpoint
  (`features/gebeya-core/api/forward.ts`): query and body unchanged, multipart
  uploads as the backend's base64 form, file answers streamed as files. Four
  URLs that AppCore's own features own were renamed in the moved screens:
  `/api/users` → `/api/access-control/users`, `/api/roles` →
  `/api/access-control/roles`, `/api/approvals` → `/api/change-requests/decision`
  (Gebeya's `/api/audit-logs` screen was merged into AppCore's, which owns that URL).
- **Three kinds of session** (`features/gebeya-core/api/zones.ts`, read by
  `proxy.ts`; a unit test checks every route file against it):
  - **Staff:** the AppCore session (`/admin/*` pages inside the AppCore shell;
    the home page is `/admin`). The menu is Gebeya's `menu-items.ts`, grouped
    into sections, each page needing `<module>:read`; branch staff do not see
    Districts.
  - **Borrower (mini app):** `/loan`, `/dashboard`, `/history`, `/apply`,
    `/bnpl` and their APIs need the borrower session — its own encrypted cookie,
    started by `/loan/connect` (super-app token validated by the backend) and
    refreshed by the proxy like staff tokens. Without it, pages go to
    `/loan/connect` and APIs answer 401.
  - **Self-authenticated:** the Telegram Mini App (`/tg`, `/api/tg/*`,
    Telegram initData on every call, no cookies, framable by Telegram Web only)
    and the integration callbacks, relayed raw with their original status and
    body (`features/gebeya-core/api/relay.ts`).
- **AppCore pages** (users, roles, settings, audit trail, compliance,
  notifications, profile) remain; Users and Roles & permissions replaced
  Gebeya's Access Control screen (next section). AppCore's own staff
  dashboard moved from `/dashboard` (the mini app's URL) to `/overview`.
  The sample-data dashboards, the component gallery, AppCore's approvals
  workspace and dark mode (the moved screens are light-only) are switched off
  in `app.config.ts`.

## Access Control merged into Users and Roles & permissions

Configuration › Access Control and Administration › Users / Roles &
permissions edited the same `User` and `Role` rows with different rules.
Access Control is gone from the menu (`/admin/access-control` redirects to
`/users`, `?tab=roles` to `/roles`); the AppCore pages carry its rules:

- **Who opens them.** A role's `access-control` flags, as before, no data
  change: `access-control:<action>` ⇒ `roles:<action>` and `users:<action>`
  (`update` also resets passwords, `delete` also restores). The codes are
  derived when the session is issued (`withAccessControlGrants`), never stored.
- **Provider scoping.** Staff tied to a loan provider (Super Admin excepted)
  list and manage their provider's accounts and unassigned ones only (scopes
  `users:*:provider` / `:unassigned`, `access-control/application/provider-scope.policies.ts`),
  and attach accounts to their own provider only (the original messages).
- **The account.** The phone number is the sign-in name (Gebeya format
  `09xxxxxxxx` / `9xxxxxxxx`); one role; loan provider, merchant and Gebeya
  branch pickers (option sources `loan-providers`, `merchants`, `branches`);
  branch staff pick merchants of their own branch only.
- **SMS, as the original.** A new merchant user receives the sign-in details;
  "Resend SMS" sends the link and e-mail again; a password reset sends the new
  password — generated by the backend by default, so the administrator never
  sees it (typing one stays possible).
- **Passwords.** Every new password is also checked against HaveIBeenPwned
  (fails open after 5 s), as the original `passwordSchema`; rule `BREACHED`.
- **Sessions.** A role or status change signs the user out; changing a role's
  permissions signs its members out (the original revoked them too).
- **Deleting** marks the account deleted (restorable on Users) — on the Branch
  and Districts pages too, which keep their original endpoints
  (`/api/access-control/users`, `/branch-users`); those now leave deleted
  accounts and roles out. The role list there is read-only (roles are edited
  on Roles & permissions only).
- **Core roles** Super Admin, Admin and Loan Provider are system roles: they
  cannot be deleted (as before) or renamed (Gebeya code checks them by name).
- **Stricter than the original:** nobody assigns a role with permissions they
  do not hold themselves (the original only kept Super Admin / Admin for Super
  Admins); a provider admin may need those permissions to hand out a role.

## Web shop (new: `/store`)

The customer side of the marketplace as a public website, next to the super
app and the Telegram Mini App. Not in the original application.

- **Browse first, verify at checkout.** Catalogue, item pages, search and the
  cart (kept in the browser) need no account. The phone number is verified by
  a 6-digit SMS code when the customer places the order (or opens *My orders*);
  it becomes the borrower id, as a Telegram-shared number does. Visitors
  without a staff session who open `/` land on `/store`; staff sign in at `/login`.
- **Same rules as Telegram, channel `WEB`.** `telegramOrdersScript` and
  `telegramPaymentsScript` take the channel: direct orders only (items sold
  `DIRECT_ONLY` or `BOTH` — BNPL-only items are not listed), one merchant per
  order (a cart with several shops is placed as one order per shop), nothing
  charged up front, paid on delivery by NIB USSD push to the verified phone
  (or, once `YAGOUTPAY_*` is set, on YagoutPay's own page with telebirr, CBE or
  another option it offers).
  Merchants manage these orders in the same Orders screen ("Website" badge).
- **YagoutPay** (`backend/src/modules/yagout-checkout`; on its REST API,
  https://portal.yagoutpay.com/docs, since 2026-12-30, migration
  `20261230090000_yagout_checkout_url`). Paying opens a checkout session at
  YagoutPay for the order's amount, and `/pay/yagout/<ref>` takes the customer to
  its page. That is a page which sends the browser on, not a redirect: the web
  server in front of the frontend may put its own host into redirects to other
  sites (IIS does with ARR's *Reverse rewrite host in response headers*), and
  customers then landed on `/login`. YagoutPay sends them back to the backend's
  `PUBLIC_APP_URL`, so that must be the address customers use. Only YagoutPay's
  answer to our own status call settles a payment. It is asked when the customer
  comes back, while the order is open on a screen, when its webhook calls, and in
  the background (job `gebeya:yagout-status`, every minute) for a day after the
  payment was started. The backend therefore needs outbound HTTPS to
  `portal.yagoutpay.com`. `backend/.env.example` explains the settings: test keys
  go with the sandbox address, live keys with the live one. On the sandbox no
  money moves and every payment succeeds, so customers see "YagoutPay (test)". The
  webhook, `https://<host>/api/payments/yagout/webhook` with the `payment.*` and
  `checkout.*` events, is optional: it only makes the answer come sooner. The money
  lands in NIB's own YagoutPay account: NIB pays the merchants through Merchant
  Payouts (below).
- **Fourth kind of session: shopper.** `backend/src/modules/storefront`:
  `/shopper-auth/otp|verify|token/refresh|logout|me` issue KV sessions with only
  the `SHOPPER` role; `@ShopperAccess()` endpoints accept nothing else, and
  shopper sessions reach nothing else (`PermissionsGuard`). The BFF keeps the
  tokens in their own encrypted cookie (`gebeya.shopper`), refreshed by
  `proxy.ts` in the `shopper` zone (`/store`, `/api/store`).
- **Codes.** Salted SHA-256 in the key/value store, 5 minutes, one resend per
  minute, 5 per hour per number, 5 wrong guesses per code; the BFF and backend
  rate-limit the endpoints per client IP. The SMS ends with the site's WebOTP
  line (`@host #code`) so phones offer the code. Without `SMS_URL` outside
  production, the code is written to the backend log; with `ALLOW_SMS_BYPASS`
  (development only) it is also shown and filled in on the code screen.
- **Buy now** (2026-11-11, migration `20261111091000_order_prepaid`: `Order.prepaid`,
  default false). *Buy now* on an item page opens a dialog (a bottom sheet on
  phones) where the customer chooses **Pay now** or **Pay on delivery** and
  verifies their phone. Pay on delivery places an ordinary order. Pay now, offered
  for items the shop doesn't confirm first, from a shop with an account number,
  while a payment method is configured, places the order (`payNow: true`) and
  pays it there (NIB prompt or YagoutPay). Such an order is `prepaid`: its payment no longer
  means "delivered" (the payment scripts skip it), so it stays *On delivery*
  and the merchant marks it delivered ("Paid online" badge, *Mark delivered*).
  If the payment doesn't go through, the order stays payable from its page or
  on delivery. Once paid, the customer can't cancel it; a merchant cancelling
  it is warned, the customer is told by SMS that the money will be refunded,
  and an audit entry `DIRECT_PAYMENT_NEEDS_REFUND` asks operations to refund
  it. For items the shop confirms first, Pay now is shown greyed out with the
  reason. The cart checkout and Telegram are unchanged.
- **Notifications.** Web shop customers get SMS (order placed, confirmed,
  delivered, cancelled by the merchant, payment received) where Telegram
  customers get bot messages (`customerNotificationsScript`).
- **Screens.** `frontend/src/features/storefront`, English and Amharic.

## Discounts: bank and merchant (Marketplace › Discounts)

The original's Discount Rules (one merchant's discount on one item or one
category) became **Marketplace › Discounts** (`/admin/discounts`;
`/admin/merchants/discount-rules` redirects). Same `DiscountRule` table (new
columns only, migration `20261102090000_discount_management`), same
maker–checker (`MerchantDiscountRule` on Merchants approvals).

- **Ownership.** A discount belongs to one merchant (`merchantId`) or to the
  bank (`merchantId` null). The owner funds it and never changes. Every order
  line records each discount it got, with its owner, name and amount
  (`OrderItemDiscount`); the merchant Orders screen shows the shop and bank
  amounts, and Discounts shows each discount's orders and total.
- **Who manages what.** Bank discounts: staff without a merchant holding the
  new **Discounts** permission (`discounts:*`). Merchant discounts: the
  merchant's users, or staff acting for it (branch staff: their branch's
  merchants), with the Merchants flags, as before. Merchant users see the bank
  discounts that reach them, read-only, with figures from their own orders only.
- **Reach and conditions.** Merchant: all its products, categories or items.
  Bank: every merchant or selected ones, and all products, categories or items.
  Types: % off (optional cap per order), an amount off each item, an amount off
  the order. Minimum: a number of items or an amount, counted over the order's
  items the discount covers at regular prices. Start and end days, inclusive.
- **Overlaps** (`marketplace/domain/discount-engine.ts`, one engine for the
  catalogue, quotes and orders in every channel): merchant discounts first, at
  most one per line (the one saving the customer the most, then the next best on
  lines still free); then bank discounts on what is left, the same way. A bank
  discount set not to combine skips lines with a merchant discount. No line goes
  below zero.
- **Item pages** (mini app, Telegram, web shop) list the discounts that need a
  quantity or an amount, marked once the basket qualifies. The mini app prices
  through the server now (`POST /api/bnpl/quote`) instead of in the browser.
- **Tiers** (2026-11-11, migration `20261111090000_discount_tiers`: a nullable
  `DiscountRule.tiers` JSON column). A discount can have up to 10 ranges, by
  number of items or by amount spent, each with its own discount ("2–4 items:
  5%, 5 or more: 10%"). Both ends are included, ranges may not overlap, and only
  the last may be open-ended. The order's covered items (at regular prices)
  pick the range; outside every range the discount gives nothing. `value` and
  the minimum hold the first range's, so code that ignores tiers still reads a
  sensible rule. Item pages show each range as its own offer.
- **Settlement.** Discounts lower what the customer pays, and so what the
  merchant receives; the bank pays merchants back for its own discounts through
  Discount Settlements (next section).

## Bank discount settlements (Marketplace › Discount Settlements)

Not in the original application. The bank pays merchants back for the bank
discounts on their orders. This section tracks every such discount, what is
owed to each merchant, the payments and what is outstanding. Manual:
[docs/discount-settlement-manual.md](docs/discount-settlement-manual.md).

- **What is owed.** Every `OrderItemDiscount` with scope `BANK` (every channel
  records them). A discount is **due** once its order is DELIVERED, is owed
  nothing when the order is cancelled, and is *not delivered yet* otherwise.
- **Settlements** (`modules/discount-settlements`, tables `DiscountSettlement`,
  `DiscountSettlementLine`). One payment to one merchant: every due discount of
  its orders placed up to a cut-off day (Addis Ababa days), copied into lines
  as they read, with the merchant's account number. The rhythm (daily, weekly,
  monthly) is the cut-off staff choose. Late deliveries go into the next
  settlement, so nothing is missed. Statuses: PENDING_APPROVAL → APPROVED → PAID,
  or VOID before payment (its lines are freed and due again).
- **Maker–checker**, on the page itself rather than through `PendingChange`. A
  run is approved in bulk, and approving is a finance task, not a merchant
  catalogue change. Preparing needs `discount-settlements:create`; approving
  needs `discount-settlements:approve` (new, like `manual-repayment:approve`),
  never by whoever prepared it, Super Admin included. Recording the transfer
  (bank reference, value date, account credited) needs `:update`; voiding needs
  `:delete`, and a checker may void what waits for approval. Audit actions
  `DISCOUNT_SETTLEMENT_PREPARED|APPROVED|PAID|VOIDED`.
- **No double payment**, enforced by the database: a filtered unique index keeps
  one live line per discount, and another keeps each transfer reference on one
  settlement. Status moves are conditional updates, so two people deciding at
  once are told someone else did. With `READ_COMMITTED_SNAPSHOT` off, a deadlock
  victim is retried.
- **Orders no longer delivered.** This application no longer moves a delivered
  order back (see "Changes in behaviour"). The original application, on the
  same database, still could. If an order in an unpaid settlement is not
  delivered any more, approval and payment are refused until the settlement is
  voided and prepared again. If it happens after payment, the amount is shown as
  *to recover*.
- **Reports** (`/discount-settlements/overview|lines|…`). Totals per state, per
  merchant and per bank discount for an order period, plus the oldest due order
  and the last payment. Every discount line can be filtered and searched. Excel:
  the overview, the lines, the settlements (the *Approved* tab is the list to
  pay) and each settlement's statement. Merchant users with the View flag see
  their own merchant's figures, read only; branch staff see their branch's
  merchants. Customer phones show in full.
- **Screens.** `/admin/discount-settlements` (Overview, Discounted purchases,
  Settlements, the Prepare dialog, a settlement panel with Approve, Record
  payment, Void and the statement). The Discounts page links to it.
- **Existing code touched**: the permission catalogue and entity map, the menu,
  the Discounts page header, and `merchant-orders.route.ts` (delivered orders
  are final).
- **Migration** `20261103120000_discount_settlements`: two new tables and the two
  filtered unique indexes; nothing existing changes.

To go live: `npm run db:setup` in `backend`, rebuild and restart both apps, give
roles the *Bank discount settlements* flags (a maker and a separate checker),
and check that merchants have account numbers.

Not done:

- **Recovering overpayments** (a paid discount whose order the original
  application later cancelled) is shown, not deducted from the next settlement
  on its own. With delivered orders final here, it should not happen.
- **No transfer from Gebeya**: the business team pays from core banking and
  records the reference. Sending the transfer through the CBS API, as affiliate
  payouts do, would need a funding account and its approval.

## Merchant payouts (Marketplace › Merchant Payouts)

Not in the original application. YagoutPay pays customers' money into one account,
NIB's, while every other direct payment goes straight to the merchant's own. This
section tracks those payments, what NIB owes each merchant for them and the
transfers that pay it. It follows Discount Settlements step by step and reuses its
days, references, Excel writer and screen parts. Manual:
[docs/merchant-payout-manual.md](docs/merchant-payout-manual.md).

- **What is owed.** Every COMPLETED `DirectPendingPayment` with method
  `YAGOUT_CHECKOUT` **and a `completedAt`**, which only YagoutPay's own answer or
  two operators (payment resolve) set. It is **due** once its order is DELIVERED, in
  full (YagoutPay's fee is NIB's cost). It is the customer's again, not the
  merchant's, when the order is cancelled or was paid twice: another completed
  payment that is not YagoutPay's wins, else the earliest YagoutPay one. One SQL
  source in `prisma-payout.store.ts` decides this for the reports, the preparing and
  the checks before paying.
- **Payouts** (`modules/merchant-payouts`, tables `MerchantPayout`,
  `MerchantPayoutLine`). One transfer to one merchant: every payment due to it that
  customers made up to a cut-off day (Addis Ababa days), copied into lines with the
  merchant's account number. PENDING_APPROVAL → APPROVED → PAID, or VOID before the
  transfer (its lines are freed). Flags of the `merchant-payouts` module: Create
  prepares, Approve approves (never one's own, Super Admin included), Update records
  the transfer, Delete voids; a checker may void what waits for approval. Merchant
  users with Read see their own only; branch staff see their branch's. Audit
  actions `MERCHANT_PAYOUT_PREPARED|APPROVED|PAID|VOIDED`.
- **No double payment**, enforced by the database: one live line per payment, and
  each transfer reference on one payout. A payout holding a payment that is not owed
  can't be approved or paid until it is voided and prepared again; found after the
  transfer, the amount shows as *to recover*.
- **Tests stay apart.** `DirectPendingPayment.sandbox` records whether a payment was
  made on YagoutPay's sandbox. The page shows the payments of the address the server
  uses (`YAGOUTPAY_BASE_URL`, read at start-up) and says *Test mode* on the sandbox;
  a test payment is never payable on the live address. The migration fills the column
  from the address of YagoutPay's page. Payments from before its checkout API have
  none: they stay null and count as tests.
- **Existing code touched**: the permission catalogue, entity map and merchant role
  template, the menu, the audit categories, and the super app's callback
  (`payment-callback.route.ts`). That callback now settles only the super app's own
  payments (method `GATEWAY`). It accepts calls it cannot authenticate, and could
  otherwise have marked a YagoutPay payment paid that NIB would then pay out.
- **Migration** `20261231090000_merchant_payouts`: two new tables with their indexes,
  and the nullable column `DirectPendingPayment.sandbox`.

To go live: `npm run db:setup` in `backend`, rebuild and restart both apps, give
roles the *Merchant payouts* flags (a maker and a separate checker), and check that
merchants have account numbers.

Not done:

- **No transfer from Gebeya**, to merchants or back to customers. What goes back to
  a customer is listed, but nothing records that it was returned.
- **One payment can't be left out of a payout.** If NIB returns a customer's money
  after the order was delivered, the merchant is still owed the payment here.
- **YagoutPay's fee** is not recorded, so the page shows what customers paid, not
  what reached NIB after the fee.

## Affiliate program (Loans & repayments › Affiliates, mini app Earn)

The original's affiliate program (its `main`: versioned programs, a rules engine,
referral codes, a commission job, payout batches, withdrawals, a points wallet and
the funded Affiliate Program account) moved to `modules/affiliates`. Same 12
tables, with its 4 migrations copied byte for byte, so a database the original
already migrated needs nothing. Manual:
[docs/affiliate-program-manual.md](docs/affiliate-program-manual.md).

- **Backend.** Rules with no I/O in `application/` (`config`, `engine`,
  `earn-rules`, `schemas`, with the original's tests); the original's library and
  routes in `infrastructure/scripts` as `ScriptDeps` factories. Seven entity types
  on `change-requests` (`AffiliateChangeHandler`). New permission module
  `affiliates`.
- **Jobs.** `affiliate-service` in `GEBEYA_JOBS` registers
  `gebeya:affiliate-commissions` (daily by default) and `gebeya:affiliate-payouts`
  (every 15 minutes; the original swept once a day with the commission run). Without
  it no commission is recorded. Both apps share the database, so run it in one.
- **Screens.** The admin console moved as it was. The mini-app side was rebuilt on
  the redesigned kit: Earn (`/earn`), an Earn chip in the headers, the code box, Pay
  with points under Ways to pay, points delivery in My orders. The rules the screens
  need are copied to `features/affiliates/lib` and kept identical by
  `frontend-copies.spec.ts`.

What changed, because this application differs from the original:

- **Points orders follow stock and discounts.** The discount engine prices them, and
  they reserve, commit and release stock like every other order. The original has
  neither.
- **Order guards.** Besides the original's guard against marking a points order
  delivered, a merchant can't reopen a cancelled one, whose points are already back.
  Points orders don't count as credit exposure in borrower validation.
- **Rejecting a payout batch frees its commissions.** `DecideChangeRequestUseCase`
  skipped `onReject` for CREATE changes, so a rejected batch would have kept them.
  It now always calls it; lending-config's handler guards itself.
- **"Not available right now" answers 422, not 503**, because AppCore hides the
  message of a 5xx.
- **Points orders run one at a time** (`sp_getapplock`, before the order is created),
  and a reservation runs again when SQL Server picks it as a deadlock victim. See
  "Simultaneous orders" below.
- **The Approvals page shows what a program change changes.** The summary keeps the
  lines that differ; the raw settings stay under Details.
- **Pay with points shows only to people who have points.** The original told
  everyone "You need N points; you have 0".

Referral codes and paying with points exist only in the super-app mini app, as in
the original, not in the web shop or Telegram.

**Open: simultaneous orders.** With `READ_COMMITTED_SNAPSHOT` off, as on the dev
`BNPLDB`, orders created at the same moment deadlock on the order tables, because a
reader waits for another transaction's uncommitted rows. On a small test database,
two regular orders at the same moment failed with a 500 in 5 of 5 rounds (one of the
two each time), and five at once all failed. With the setting on, the same runs all
passed. A large table may behave better, since SQL Server then seeks instead of
scanning; that was not measured. The regular order path is not affiliate code and was
not changed. Turning the setting on (`ALTER DATABASE … SET READ_COMMITTED_SNAPSHOT
ON`) needs a moment of exclusive access and also applies to the original app.

## Merchant self-registration (Marketplace › Merchant applications, Registration criteria; web shop /store/sell)

Not in the original application. Businesses apply on the web shop's **Sell on
Gebeya** page; administrators configure the form, the criteria and what happens
on its own; reviewers decide. Manual:
[docs/merchant-self-registration-manual.md](docs/merchant-self-registration-manual.md).

- **The registration policy** (`modules/merchant-onboarding/application/policy.ts`):
  one JSON document. The form: sections and questions of 13 types, each with
  *show when* / *required when* conditions; choices typed, or taken from product
  categories, branches, districts or any reference data list. Seven built-in
  questions become the merchant and its user. The criteria: rules with a
  requirement and an optional *applies when*, nested all/any/not groups over
  the answers and 8 facts the server looks up (account or name already used,
  existing account for the phone or e-mail, super-app account link, customer,
  NPL, earlier declines); a rule not met declines, sends to review or only
  costs points. The decisions: decline / approve on its own, dual control,
  score marks, the wait before applying again, decline reasons shown, and what
  an approval creates. Versions are rows of `MerchantRegistrationPolicyVersion`;
  version 0 is the built-in template, closed.
- **One engine** (`application/engine.ts`): which questions are asked and
  required, answer checks, evaluation and the next step. The applicant's form,
  the builder's Test tab and the server run the same code: `policy.ts` and
  `engine.ts` are copied to `frontend/src/features/merchant-onboarding/lib`
  and kept identical by `frontend-copies.spec.ts`, as the affiliate engine.
- **Applicants** are web shop shopper sessions (the SMS code):
  `/storefront/merchant-application/*` (`@ShopperAccess`; the form is
  `@Public`), BFF `/api/store/merchant-application/*`. Drafts saved as they
  type; one open application per phone (a filtered unique index the migration
  creates); files in `MerchantApplicationFile` (VARBINARY; the type is read
  from the bytes: PDF, JPEG, PNG, WebP). A submission that would be declined on
  requirements the applicant can see answers 422 `{ wouldDecline, reasons }`;
  submitting again with `confirmDecline` goes through.
- **Staff**: `/merchant-onboarding/policy*` (new module `merchant-registration`)
  and `/merchant-onboarding/applications*` (new module `merchant-applications`;
  branch staff see their branch's). A change to the policy is a
  `MerchantRegistrationPolicy` change request on **Merchants approvals**, refused
  at approval when another version was published meanwhile. A reviewer's approval
  is a `MerchantApplication` change request there (dual control) or immediate;
  the merchant and its user are created in one transaction
  (`PrismaMerchantProvisioner`), a checker's rejection puts the application back
  in review with the reason. History in `MerchantApplicationEvent`; audit actions
  `MERCHANT_APPLICATION_*` and `MERCHANT_REGISTRATION_POLICY_*`.
- **The merchant user**, as *Branch › Merchant Users* creates one: the role from
  the settings (default "Merchant"; administrator roles refused), the verified
  phone (`0…`) as sign-in name, a generated password by SMS, changed at the first
  sign-in. SMS to applicants (received, information needed, approved, declined)
  are in English, like Gebeya's other SMS. Under `ALLOW_SMS_BYPASS` no SMS goes
  out, so the approved application offers *Show sign-in details* to its reviewers
  and to the applicant on `/store/sell` (`POST …/test-sign-in`, `TestSignIn`):
  the approval's password is not kept, so each request sets a new temporary one
  (ends the user's sessions and a lockout after wrong passwords, audited as
  `MERCHANT_APPLICATION_TEST_SIGN_IN`). Without the bypass the endpoints answer 404.
- **Screens.** `/store/sell` (English, Amharic): since 2026-11-11 the
  registration is the page's main card (phone step, then the form's steps and
  the review, or the application's status), with requirements and how it works
  beside it; `/store/sell/apply` redirects to `/store/sell#apply`.
- **Merchant terms** (2026-11-11, no migration: part of the policy JSON). The
  policy has `terms` (title and body, English and Amharic), edited under
  *Decisions & approval › Merchant terms* and approved like any policy change. A
  checkbox question with *Link to the merchant terms* shows "Read the merchant
  terms" beside its statement. The terms open in a dialog, where *I accept*
  ticks the checkbox; they can also be read from "Before you start" on
  /store/sell. A version can't be published with a linked question and no
  terms. Each application keeps its `policyVersion`, so the terms it accepted
  are known. The built-in template has starting terms (for legal review);
  versions published before this have none until an administrator adds them.
  `/admin/merchant-applications`, `/admin/merchant-applications/[id]` and
  `/admin/merchant-registration` (Form, Criteria, Decisions & approval, Test,
  History). Merchants approvals shows a policy change as a list of differences
  and an application approval as a summary with a link to the application.
- **Existing code touched**: the two entity types on Merchants approvals
  (`change-payload.ts`; off the general Approvals screen), the permission
  catalogue and entity map, `storeForward`/`shopperForward` exported from
  `storefront.routes.ts`, the web shop footer link, the menu.
- **Migration** `20261103090000_merchant_self_registration`: four new tables and
  the filtered index; nothing existing changes.

To go live: `npm run db:setup` in `backend`, rebuild and restart both apps,
give roles the two new modules' flags, check that the "Merchant" role exists,
then publish the form and criteria with *Accept applications* on (two people).

Not done:

- **Documents are kept** with submitted applications, whatever their outcome
  (a withdrawn draft's are deleted). A retention rule for declined and withdrawn
  applications is a decision for the bank.
- **The account number** is checked for its format and against merchants and
  the super-app links (`PhoneAccount`), not against the core banking system:
  no account lookup is integrated in this application.
- **No staff notification** of new applications; the queue's counts show them.

## Audit Logs merged into Governance › Audit

Configuration › Audit Logs (both tables, combined in memory: only the newest
10,000 records were reachable) and Governance › Audit (the chain only, Super
Admin only) are one page now: **Governance › Audit**. `/admin/audit-logs`
redirects there; the old screen and its API (`/business-audit/logs`) are gone.

- **History.** `npm run cli -- audit:import-history` copies the original
  `AuditLog` table into the chain once: each record keeps its time, actor (the
  phone number as the username), action, entity, IP address, device and details,
  gets a fixed id derived from the original (a re-run skips it) and the markers
  `importedFrom: AuditLog` and `legacyId`. The original table is not changed.
  At the end it records `AUDIT_HISTORY_IMPORTED`; from then on Gebeya's checks
  of past events (reversal and repayment markers) read the chain only. Until it
  has run, the backend logs a reminder at start-up and keeps reading both
  tables. **Run it once per environment after deploying**, from `backend/`
  (the frontend has its own `cli` script without this command): `--dry-run`
  counts first; in production it needs `--reason "<change ticket>"` and `--yes`
  (or a typed confirmation), and on an image without sources it is
  `node dist/cli/main.js audit:import-history …`. On the test copy: 7,543 records in about 2 minutes on SQL Server
  Express; `audit:verify` reports the chain intact.
- **Who opens it.** The `audit-logs` read flag, as before (it opens
  `audit:read`), and the **Auditor** role. As the original, only Super Admin and
  Auditor see a record's details, IP address and device
  (`audit:read-details`); other readers see who did what, to what, when.
- **Search** also finds records by the actor's name or e-mail, as before.
- **Export** adds Ethiopian local time, the device and the details. The actor
  is the username (phone number); the old export also had the name and e-mail.
- Retention counts from each record's own time; imported records sit after the
  newer ones in the chain, so they may outlive the retention period by up to
  the gap between the oldest record and the import.

## Changes in behaviour

Security fixes; they close holes in the original without changing any flow the UI uses:

| Original | Now |
|---|---|
| `POST /api/payments` let a borrower record a repayment without paying (the UI never called it; `RepaymentDialog` uses the gateway) | Not exposed |
| `POST /api/external/disbursement` sent money to any client-supplied account and amount, unauthenticated | Borrower session required; only the borrower's own **pending** disbursement, with exactly the account and amount recorded when the loan was taken |
| `POST /api/initiate-payment`, `/api/direct-payment/initiate` accepted any loan / order; the direct amount was client-chosen | Only the borrower's own loan / order; a direct payment must equal the order total (the UI always sent it) |
| `/api/bnpl/orders`, `/api/delivery-otp`, `/api/applications*` trusted the borrower id in the request | Scoped to the session's borrower (as in the original, the check is skipped while `ALLOW_MINIAPP_BYPASS` is on — development only) |
| `PUT /api/borrowers` (status, e.g. clearing NPL) accepted any session, borrowers included; unused by the UI | Not exposed |
| `POST /api/settings/loan-amount-tiers`, `/api/settings/required-documents` bypassed maker–checker / had no auth; unused by the UI | Not exposed |
| USSD endpoints were open | Still open unless `USSD_API_TOKEN` is set (then `x-ussd-token` is required) |
| Super-app token in a browser cookie | Server-side only |
| 5xx error messages (stack details, SQL errors) reached the browser | AppCore masks them; business refusals that the UI shows (loan denials) answer 422 |
| The borrower dashboard read fresh product limits from the USSD channel's endpoint (server to server) | It reads them from the borrower endpoint built for it (`/borrower/eligibility`) |
| Anyone with Access Control could edit (re-point the phone of) and reset a Super Admin's account; only deletion was guarded | Only a Super Admin manages a Super Admin account |
| `PUT`/`PATCH`/`DELETE /api/users` and `/api/districts/branch-users` accepted any account id from staff holding only the branch permission: change a Super Admin's phone, then "reset password" and receive it by SMS | The branch permission reaches the merchant users of one's branch (`/api/users`) and branch staff accounts (`/branch-users`) only — the accounts those pages list |
| `POST /api/bnpl/orders` took the BNPL `loanAmount` from the browser, whatever the order cost | It must equal the order's price as charged now (409 with the new price otherwise; the mini app sends the server's quote) |
| `PUT /api/merchants/orders` refused only cancelling a delivered order: it could be moved back to on delivery, then cancelled (the screen never offers either) | A delivered order's status no longer changes: its loan is out and its bank discounts are owed to the merchant (discount settlements) |

Visible differences:

| Original | Now |
|---|---|
| Gebeya's own sidebar and header | The AppCore shell (sidebar, breadcrumbs, search, notifications, user menu); the screens' accent colour is still the user's loan provider's |
| Super Admin saw only the modules its stored role map listed (the API let it do everything) | Super Admin sees every Gebeya module, like the API: four menu entries hidden by a stale role map in the data (Merchant Dashboard, Reversal Approval, NPL Collection, Merchants Approvals) now appear |
| `/admin/login`, `/admin/change-password` | AppCore sign-in (`/login`) and account security (`/profile`); the old URLs redirect |
| Configuration › Access Control (users and roles tabs) | Administration › Users and Roles & permissions (see above); `/admin/access-control` redirects |
| Configuration › Audit Logs | Governance › Audit, with the original history imported (see above); `/admin/audit-logs` redirects |
| Merchants › Discount Rules | Marketplace › Discounts, bank and merchant (see above); `/admin/merchants/discount-rules` redirects |
| A discount's minimum quantity counted one order line | It counts every line the discount covers (e.g. 3 shoes of different models) |

## Defects found in the original

- `PUT /api/admin/applications` (approve) referenced an undefined
  `disbursedDate`, so approving always failed; fixed (`disbursementDate`). The
  screen is not linked from the menu.
- `GET /api/reports/aging-summary` queried columns and relations that do not
  exist (`status`, `provider`, `repayments`) and could only answer 500; not
  ported (unused).
- `PUT /api/users` failure path referenced an out-of-scope `body` (a
  ReferenceError instead of the error answer); fixed.
- Two settings components called React hooks after an early `return` (the
  data provisioning card and the upload viewer), which throws "Rendered more
  hooks" as soon as the condition flips; fixed by moving the hooks above it.
- Two server pages read `searchParams` synchronously (`/dashboard`,
  `/apply/upload`), which Next.js 16 removed; the new pages await it.
- The Branch screen asks `GET /api/approvals` for pending merchant creations;
  that route only ever answered POST (405), so the list never showed. Kept as is.
- The payment callback validates the gateway's token **best effort** and
  processes known references even when validation fails — kept as is (it is
  the gateway contract), but worth confirming with the bank.
- The CBS credit webhook checks a token only when `CBS_NPL_INBOUND_TOKEN` is
  set; without it, anyone can post notifications. Kept as is: **set it in
  every deployed environment.**
- Discounts: a discount created by staff without a merchant was shown in the
  catalogue for every merchant but never charged; an amount-off discount was
  shown off each unit but charged once per line; the mini app worked out
  totals in the browser with its own rules, so a pay-later loan could differ
  from the order total; Buy X get Y could be created but was never applied.
  Fixed by the discount engine (see Discounts); Buy X get Y rules are listed as
  not applied and can only be changed to another type or removed.

## Not ported (unused / dead)

`sendDueDateReminders` (never called), `/api/hub/negotiate` (empty route),
`/api/auth/login|logout|session|change-password` (replaced by AppCore auth),
`/api/direct-payment/callback`'s forwarder logic (the BFF relays it to the
payment callback directly), `aging-summary` (see above),
`/check-eligibility/select-customer` (a developer tool listing every
provisioned borrower through its own database client), and the unused UI files:
the carousel, chart, form, menubar, slider and sidebar components of the kit,
`product-selection`, `provider-selection`, `use-signalr`, `use-mobile`,
`use-loan-history`, `use-phone-accounts`.

## Layout

```
backend/src/modules/
  (AppCore)  auth, users, roles, authorization, audit, approvals, notifications,
             reference-data, settings, compliance, documents, options, health
  (Gebeya)   gebeya-core     shared kernel: actor, borrower context, business audit,
                             as-of date, script deps, handler contract
             borrower-auth   mini-app sessions          loans          lending, eligibility, jobs, USSD
             repayments      gateway / manual / pending  borrowers      accounts, agreements, NPL list
             reversals       reversal maker–checker      marketplace    merchants, shop, orders
             change-requests PendingChange workflow      cbs-npl        NPL collection
             lending-config  providers, products, tax    scoring        credit score engine
             organization    districts, branches         sms            gateway, templates, campaigns
             nib-push        USSD push payments          telegram       bot + Mini App
             yagout-checkout YagoutPay's hosted page    merchant-onboarding  self-registration
             discount-settlements  what the bank owes merchants for its discounts
             merchant-payouts      what NIB owes merchants for YagoutPay payments
             reports         reports, admin dashboard
             access-control  users, roles, branch staff  data-fixes     operator data fix
frontend/src/
  app/(app)/admin/...        staff pages (AppCore shell)      app/(borrower)/...  mini-app pages
  app/tg/...                 Telegram Mini App               app/api/...         BFF routes (original URLs)
  features/gebeya-core/      BFF toolkit: forward, relay, borrower session, zones, page data
  features/<area>/           components/ (moved screens) and api/ (BFF routes) per business area
  shared/shadcn/, shared/gebeya/   the screens' UI kit and shared libraries
```

## Configuration

| Setting | Where | Why |
|---|---|---|
| `BODY_LIMIT=20mb` | backend | Uploads (up to 10 MB) reach the backend as base64 JSON |
| `experimental.proxyClientMaxBodySize: '12mb'` | `frontend/next.config.ts` | The same uploads pass the proxy |
| `CBS_NPL_INBOUND_TOKEN`, `USSD_API_TOKEN`, `TELEGRAM_*`, `DATA_FIX_TOKEN` | backend | The integrations' own authentication (see above) |
| `TELEGRAM_BOT_USERNAME` | frontend | Link shown when `/tg` opens outside Telegram |
| `ALLOW_MINIAPP_BYPASS` (+ backend `DEV_BORROWER_ID`) | both | Development only: the mini app without the super app. The frontend follows the flag (as the original); the backend refuses it in production |
| `ALLOW_SMS_BYPASS` | backend | Development only, for environments without an SMS gateway: no SMS is sent, each message goes to the backend log, and the codes of the web shop sign-in, delivery confirmation and staff SMS MFA are shown on screen, as are the sign-in details of an approved merchant application (*Show sign-in details*). Refused in production |

## Deployment and tooling (SQL Server)

AppCore shipped PostgreSQL tooling; for SQL Server:

- **Ported:** `backend/scripts/db-setup.js` (creates the database, applies the
  migrations; used by `npm run db:setup`, the migrate container and the API
  tests), the pre-deploy backup (`backend/scripts/db-backup.js`, the
  `db-backup` service of `docker-compose.staging.yml`: `BACKUP DATABASE ...
  WITH COPY_ONLY` on the database server, into `DB_BACKUP_DIR`), the
  environment templates, `backend/docker-compose.yml` (SQL Server 2022
  Developer + Redis for local work) and the local compose host rewrite.
- **Still PostgreSQL — to do before CI can run:** the GitLab pipeline jobs
  that provision a database (`verify`, the API tests, the migration check, DAST)
  still start a `postgres` service. They need a SQL Server service
  (`mcr.microsoft.com/mssql/server`) and `sqlserver://` URLs.
- **API test suite (`backend/test`):** it now runs on SQL Server (21 of 53
  tests pass against a throwaway `GebeyaNew_e2e` database), but most of it
  signs in as AppCore's demo users (`admin`, role `USER`, ...), which the
  Gebeya seed does not create (it creates one Super Admin, by phone number).
  Adapting those suites to Gebeya's identities is follow-up work.

## Testing

- Backend: typecheck, lint, 46 unit-test files (350 tests), the OpenAPI
  contract and the route check (`routes:list --check`: every endpoint
  declares its access). API test `test/staff-administration.e2e-spec.ts`
  (8 tests, whole app over HTTP on a throwaway `*_e2e` database): Access
  Control flags in the session, provider scoping, the original messages,
  Super Admin protection, the SMS reset, members signed out on a role change,
  and the Branch / Districts endpoints refusing other accounts.
  `test/audit-history.e2e-spec.ts` (4 tests): the history copied once and
  re-runs skipped, past-event checks finding each record once, details for the
  Auditor and withheld from the flag alone, and the chain still intact.
- Frontend: typecheck, lint, format, 64 test files (1,325 tests: including the
  BFF route sweep, the forwarding and relay rules, the borrower cookie, the
  proxy zones, `bffFetch`), the production build, and AppCore's config, i18n,
  route and contract checks.
- End to end against `GebeyaNewDB`, both apps running: staff sign-in, 35
  pages and 49 BFF reads, refused writes (validation, CSRF), file downloads,
  the integration relays (raw answers), the Telegram framing and the merged
  user administration (redirect, pickers, read-only roles list) and the merged
  audit trail (redirect, imported history, export) (112 checks,
  all passing); the mini app through the development bypass (29 checks, all
  passing); and the staff, mini-app and Telegram pages in headless Chrome
  without page errors (outside Telegram, `/tg` answers "Open this page from
  the Telegram bot.", as designed). Only reads and refused writes were made,
  except one CBS credit notification posted to show the webhook is open
  without its token (stored as FAILED in the test copy).
- Local SQL Server Express can stall for 15–40 s under a burst of concurrent
  requests right after start (the first sorted reads, then fine); production
  should run on a full SQL Server edition.

## Test database

`GebeyaNewDB` on the local SQL Server is a COPY_ONLY backup/restore of `BNPLDB`
(the original database is never written by this project's tests). The API test
suite uses its own throwaway database, `GebeyaNew_e2e`.
