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
| Audit | New records go to AppCore's hash-chained `audit_logs`. Every read (audit screen, reversal markers, repayment trails) spans **both** `audit_logs` and the legacy `AuditLog` table (`AuditLogFacade`), so history needs no import | Tamper evidence going forward; history and idempotency markers preserved |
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
  `/api/access-control/roles`, `/api/audit-logs` → `/api/business-audit/logs`
  (the backend path moved too: AppCore's audit API also answered
  `GET /audit-logs`), `/api/approvals` → `/api/change-requests/decision`.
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

Visible differences:

| Original | Now |
|---|---|
| Gebeya's own sidebar and header | The AppCore shell (sidebar, breadcrumbs, search, notifications, user menu); the screens' accent colour is still the user's loan provider's |
| Super Admin saw only the modules its stored role map listed (the API let it do everything) | Super Admin sees every Gebeya module, like the API: four menu entries hidden by a stale role map in the data (Merchant Dashboard, Reversal Approval, NPL Collection, Merchants Approvals) now appear |
| `/admin/login`, `/admin/change-password` | AppCore sign-in (`/login`) and account security (`/profile`); the old URLs redirect |
| Configuration › Access Control (users and roles tabs) | Administration › Users and Roles & permissions (see above); `/admin/access-control` redirects |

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
             reports         reports, admin dashboard    business-audit audit-log screen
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

- Backend: typecheck, lint, 44 unit-test files (344 tests), the OpenAPI
  contract and the route check (`routes:list --check`: every endpoint
  declares its access). API test `test/staff-administration.e2e-spec.ts`
  (8 tests, whole app over HTTP on a throwaway `*_e2e` database): Access
  Control flags in the session, provider scoping, the original messages,
  Super Admin protection, the SMS reset, members signed out on a role change,
  and the Branch / Districts endpoints refusing other accounts.
- Frontend: typecheck, lint, format, 64 test files (1,333 tests: including the
  BFF route sweep, the forwarding and relay rules, the borrower cookie, the
  proxy zones, `bffFetch`), the production build, and AppCore's config, i18n,
  route and contract checks.
- End to end against `GebeyaNewDB`, both apps running: staff sign-in, 35
  pages and 49 BFF reads, refused writes (validation, CSRF), file downloads,
  the integration relays (raw answers), the Telegram framing and the merged
  user administration (redirect, pickers, read-only roles list) (110 checks,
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
