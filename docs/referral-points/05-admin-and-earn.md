# Phase 7: admin dashboard, Earn page and checkout screens

Status: **built and tested with unit and component tests.** Not yet tried in a
browser against a running backend and database: see *Not verified* at the end.

## Staff: Loans & repayments › Referrals & points (`/admin/affiliates`)

The old Affiliates page (Programs, Commissions, Payouts, Account, …) is
replaced. The page opens for `affiliates:read` **or** `points:read`; each tab
and button checks its own permission.

| Tab | Permission | What it shows and does |
|---|---|---|
| Overview | `affiliates:read` | Whether codes are accepted, the rules version, a waiting change, earned this month, the program budget used/left; affiliates (customers / agents / inactive); referred orders by status (each opens Reports filtered); points pending / released / taken back; sales that earned points; top affiliates; and, with `points:read`, the points customers hold and their value at today's rate |
| Affiliates | `affiliates:read` (add: `affiliates:create`, activate/deactivate: `affiliates:update`) | Search by name, code or phone; filter by status and customer/agent; **Add agent** (phone of a customer account with a linked bank account, optional name and code); a detail sheet with the wallet, the latest referred orders and activate/deactivate (a reason is required to deactivate) |
| Earning rules | `affiliates:read` (change: `affiliates:update`) | The rules in force in plain words and their history; **Change rules** opens the whole rule set as a form and sends it to Approvals (disabled while a change waits) |
| Points & rewards | `points:read` (change and adjust: `points:update`) | The exchange rate and redemption policy, with **Change settings** (to Approvals); points available / pending / reserved / spent with their ETB value; **Adjust points** (add or remove, with a reason, to Approvals); **Run reconciliation** with its findings; wallets, the ledger (by type, reference, order or wallet) and the settings history |
| Reports | `affiliates:read` | Every referred order: affiliate, buyer, amount paid or financed, referral status and reason, points and their status, when pending points become available; filters by period, status, affiliate and search; **Export to Excel** (up to 20,000 rows) |

Approvals: rule and settings changes show a **What changes** card with the
plain-language summary (and the maker's note). Their raw configuration stays
under Details. Manual adjustments show the customer, the points and the reason.

## Customer: the Earn page (`/earn`) and the Earn chip

- **Your points:** points available and their ETB value at today's rate,
  pending points, points held for open orders, and whether they can be used at
  checkout yet.
- **Your referral code** with Copy and Share; a paused code says so. Without a
  code: **Get my code** when the customer qualifies, otherwise the reasons in
  plain words (or "invites are not open").
- **How it works**: the rules in force, in the customer's words.
- **Orders with your code**: order reference, date, where it stands (waiting,
  pending until a date, earned, not eligible with the reason, cancelled, taken
  back) and the points. Nothing about the buyer is shown.
- **Points history**: every ledger entry in the customer's words.

The **Earn** chip in the shop, loan and history headers shows when the program
is open, the customer is an affiliate or has points; a dot means points to
spend. The old "enter a friend's code once" card is gone: a code now belongs
to one order and is entered at checkout.

## Checkout

| Where | What changed |
|---|---|
| Product page → **Pay on delivery** sheet | **Use my points** (switch, slider, "use the most") and **Have a referral code?** (checked on Apply). The sheet shows *Loyalty points −X ETB* and what is left to pay; when points pay everything, it says the delivery is confirmed with a code. The old "Pay with points" box is removed. |
| Pay later, step 3 (**Confirm your loan**) | The same points and code box above the loan calculator; the calculator finances the amount **after** points (and refuses below the product's minimum loan, as the server does). |
| Both | The order is placed only once the server has priced exactly the points chosen; it sends `redeemPoints` with a `requestId` (kept for retries) and the `referralCode`. |
| My orders | *Loyalty points −X ETB* on the order; orders paid entirely with points are confirmed with the delivery code (`PUT /bnpl/orders` with `deliveryCode`). Points orders of the earlier program keep their old confirmation until Phase 8. |

## Merchant screens

- **Orders:** points appear as their own line, *Loyalty points −X*, apart from
  shop and bank discounts. Under them, a label says what the bank pays the
  merchant for the order (bank discounts and points together) and where that
  payment stands in Discount Settlements:

  | State | Label (merchant; staff read "the merchant") |
  |---|---|
  | Not delivered | ⚪ *Bank will pay you X* · after the order is delivered |
  | Delivered, in no settlement | 🟠 *Bank owes you X* · due, paid in the next discount settlement |
  | In a settlement | 🟠 *Bank owes you X* · in settlement DS-…, awaiting approval |
  | Approved | 🔵 *Bank owes you X* · settlement DS-… approved: payment on its way |
  | Paid | 🟢 *Bank paid you X* · paid on (date) · bank ref (FT…) · DS-… |
  | Cancelled | ⚪ *Nothing owed by the bank* |

  A red line warns when a settled order is no longer delivered. Hovering
  explains how the bank pays.
- **Dashboard (D4):** revenue stays net; the revenue card adds *Order value X −
  loyalty points Y* and a *From the bank* box: *X still to come · Y paid*, plus
  what orders on their way will add once delivered. Today's revenue adds the
  points of the day, and Payment types counts points-only orders.

## Backend added in this phase (read-only)

| Endpoint | Permission | Answer |
|---|---|---|
| `GET /referrals/overview?from=&to=` | `affiliates:read` | the figures behind the Overview tab |
| `GET /referrals/orders?affiliateId=&status=&from=&to=&search=&page=&pageSize=` | `affiliates:read` | referred orders with their commissions (up to 1,000 a page, for the export) |
| `GET /referrals/me/orders?page=&pageSize=` | borrower | the customer's own referred orders, with no buyer details |

Days are Addis Ababa days, both ends included.

## Removed

- The old staff Affiliates UI (`features/affiliates/components/admin`), the
  old Earn page and its sheets, the referral code card, "Pay with points", and
  their hooks, libraries and types.
- Their BFF routes `/api/affiliates/**` and `/api/referral-code`.
- `backend/.../affiliates/application/frontend-copies.spec.ts`, which compared
  the old program's rule files with the frontend copies that were removed.

**Kept until Phase 8:** `POST /api/earn` (the old program's points-order
delivery confirmation) and the old backend module. Nothing new calls the old
module.

## Navigation

The menu item is now **Referrals & points** (Amharic: *ሪፈራል እና ነጥቦች*), shown
with `affiliates:read` or `points:read`. **The Amharic label and description
should be checked by a native speaker.**

## Tests

| Spec | Covers |
|---|---|
| `referrals/application/referral-report.service.spec.ts` | overview adds the program and budget; an affiliate sees only their orders, without buyer details; plain-words states |
| `referral-points/api/referral-points.routes.spec.ts` | staff routes forward with the staff session; the Earn and checkout routes only with the borrower session |
| `referral-points/components/checkout/checkout-extras.spec.tsx` | no points or code until chosen; points sent only once priced by the server; a refused and an accepted code |
| `referral-points/components/admin/referral-points-page.spec.tsx` | Overview figures; rules held while a change waits; a points-only user sees only Points & rewards, without the change buttons |

The BFF sweep (`bff-routes.spec.ts`) also covers every new route.

## Not verified

- The screens haven't been tried in a browser against a running backend and
  SQL Server: layout on small phones, the super-app web view, and the full
  order → delivery → points journey.
- The report and overview queries haven't run on SQL Server (Phase 8, with
  the other stores).
