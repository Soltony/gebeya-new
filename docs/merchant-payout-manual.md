# Merchant Payouts: User Manual

When a customer pays with **YagoutPay** (telebirr, M-PESA, a bank app), the money
goes into **NIB's** YagoutPay account, not the merchant's. NIB then owes it to the
merchant. **Marketplace › Merchant Payouts** (`/admin/merchant-payouts`) lists every
such payment, shows what NIB owes each merchant and organises the transfers, so
that each payment is paid over exactly once. What changed in the code is in
[MIGRATION.md](../MIGRATION.md#merchant-payouts-marketplace--merchant-payouts).

Two things are **not** on this page:

- Payments by **NIB prompt** or in the **super app**. That money goes straight to
  the merchant's own account.
- What the bank owes merchants for its **discounts**. That is on
  [Discount Settlements](discount-settlement-manual.md). A merchant can be owed
  something on both pages for the same order.

This manual has three parts:

- **Part 1 – Paying merchants** is for the finance and business teams.
- **Part 2 – Reference**: statuses, figures, Excel files.
- **Part 3 – Going live and testing** is for IT.

---

## How it works in one picture

```
 Customer                  Gebeya                                 NIB staff
 ────────                  ──────                                 ─────────
 Pays with YagoutPay ──► payment recorded
 (into NIB's account)        │
                             ▼
                     NOT DELIVERED YET ──order cancelled──► BACK TO THE CUSTOMER
                             │ order delivered
                             ▼
                            DUE ◄────────────────────── voided ─────────┐
                             │ prepared (maker)                         │
                             ▼                                          │
                     AWAITING APPROVAL ── approved (a second person) ──►│
                             │                                  APPROVED, TO PAY
                             │                                          │ transferred from
                             │                                          │ core banking, FT
                             │                                          ▼ recorded
                             └──────────── voided ─────────────────── PAID
```

A **payout** is one transfer to one merchant. It covers every payment due to that
merchant that customers made up to a **cut-off day**.

**What the merchant gets:** the full amount the customer paid. What YagoutPay
charges is NIB's cost.

**When it is due:** once the order is delivered. An order paid on delivery counts
as delivered when the payment arrives. An order paid in advance (*Buy now*) counts
as delivered when the merchant marks it delivered.

---

# Part 1 – Paying merchants

## 1. One-time setup

### 1.1 Give people access

On **Administration › Roles & permissions**, the module **Merchant payouts for
YagoutPay payments** has these flags:

| Flag | Lets the person |
|---|---|
| **Read** | open the page: the overview, the payments, the payouts and the Excel files |
| **Create** | prepare payouts (the *maker*) |
| **Approve** | approve payouts (the *checker*), and void one still waiting for approval |
| **Update** | record the transfer once the money has been sent |
| **Delete** | void a payout that has not been paid |

A typical setup:

- **Finance maker**: Read, Create, Update, Delete.
- **Finance checker**: Read, Approve.
- **Merchant** role: Read (optional). Merchant users then see their own payments
  and payouts, read only, and can download their statements.

Nobody approves a payout they prepared, Super Admin included. Branch staff see and
prepare only for their branch's merchants.

### 1.2 Check the merchants' account numbers

A payout copies the merchant's **account number** when it is prepared: that is the
account to pay into. A merchant needs one to take online payments, so it is rarely
missing. If it was removed since, the merchant is flagged *No account number on
file*: add the number on the merchant before you prepare.

## 2. The payout cycle

You choose the rhythm: daily, weekly or monthly. Each time, the steps are the same.

### Step 1 – See what is due (Overview)

- **Outstanding**: owed and not paid yet (due + awaiting approval + approved).
- **Due, not in a payout**: what the next payouts will take.
- **Awaiting approval** and **Approved, to pay**: payouts on their way.
- **Paid**.
- **Not delivered yet**: due once the order is delivered.

The line under the tiles says how much customers paid in all, and how much of it
goes back to customers (section 4). **By merchant** shows each merchant's position.
**Oldest due** is the age of its oldest due payment; past 30 days it shows in amber.

### Step 2 – Prepare (maker)

Click **Prepare payouts** (or **Prepare** on a merchant's row).

1. **Customers paid up to and including**: the last day of the period, e.g. Sunday
   for a weekly run.
2. Tick the merchants to pay (all, by default). Check the warnings.
3. Optionally add a note, e.g. *Week 1 payout*.
4. Click **Prepare N payouts**.

Gebeya creates one payout per merchant, with a reference such as
**MP-261231-7F3K9Q**. It takes every due payment up to the cut-off day, including
those of earlier periods whose order was delivered late. Orders delivered after you
prepare go into the next payout, so nothing is missed.

### Step 3 – Approve (checker)

Open **Payouts › Awaiting approval**. Open each payout to check its payments and
amount. Then tick the payouts and click **Approve**. To refuse one, open it and
click **Void**, giving the reason.

### Step 4 – Transfer, then record it (business team)

1. Open **Payouts › Approved, to pay**. **Download the list to pay** gives an Excel
   file with each merchant, account number and amount.
2. Make each transfer from core banking. Gebeya does not send money.
3. Open the payout in Gebeya and click **Record transfer**. Enter:
   - the **transfer reference** (FT number), exactly as core banking prints it;
   - the **value date**;
   - the **account paid into** (the merchant's account, filled in for you).

The payout is now **Paid**. Transfer exactly the amount shown. If it must change,
void the payout before you transfer anything and prepare it again.

## 3. How double payment is prevented

- A payment is in **one** live payout only. The database refuses a second one, even
  when two people prepare at the same moment.
- A **transfer reference** is recorded on **one** payout only.
- When an order was paid twice, the merchant is owed **one** payment, not two.
- A paid payout cannot be paid again or voided.
- Every step is in the audit trail (*Governance › Audit*): who prepared, approved,
  paid or voided, when, and the amounts.

## 4. Money that goes back to the customer

Payments listed as **Back to the customer** are not owed to the merchant:

- **Order cancelled**: the customer paid, then the order was cancelled.
- **Order paid twice**: the order has another completed payment, which is the one
  the merchant gets. **Before you return the money, check in core banking that the
  other payment really reached the merchant's account.**

Gebeya does not send this money back, and has no place to record that you did. Keep
your own record.

If NIB returns a customer's money **after** the order was delivered, Gebeya still
counts the payment as owed to the merchant, and one payment can't be left out of a
payout. Pay the payout in full, and recover that amount from the merchant.

## 5. When something needs attention

The overview shows a red **Needs attention** box in two cases:

- **A payment in an unpaid payout is not owed to the merchant**, for example because
  the order turned out to be paid twice. The payout can't be approved or paid. Void
  it and prepare again: the new one leaves that payment out.
- **A payment was paid to the merchant although it was not owed.** The amount shows
  as **to recover** on the merchant's row and on the payout. Agree on the recovery
  with the merchant outside Gebeya.

---

# Part 2 – Reference

## Statuses of a payment

| Status | Meaning | Owed to the merchant? |
|---|---|---|
| Not delivered yet | the order is waiting for the merchant or on its way | not yet |
| Due | delivered, in no payout | yes |
| Awaiting approval | in a prepared payout | yes |
| Approved, to pay | in an approved payout | yes |
| Paid | in a paid payout | paid |
| Back to the customer | the order was cancelled or paid twice | no |

## Statuses of a payout

| Status | Next |
|---|---|
| Awaiting approval | approve (another person) or void |
| Approved, to pay | record the transfer, or void |
| Paid | final |
| Void | final; what the merchant is still owed is due again |

## Figures

- **Outstanding** = Due + Awaiting approval + Approved, to pay.
- The **period** filters by the day the customer paid (Addis Ababa time). The
  *Awaiting approval* and *Approved, to pay* tiles count every payout, whatever its
  period.
- Only payments YagoutPay confirmed count (or two members of staff, through *Pending
  Payments* and its approval, when YagoutPay's portal shows the payment succeeded).
- A payment that YagoutPay reports as **less than the order's amount** waits in
  *Pending Payments*. Once resolved there, it counts as paid in full, and NIB owes the
  merchant the full amount. Resolve it only when YagoutPay received all of it.
- On the payouts' *All* tab and in its Excel file, the total leaves void payouts out.

## Excel files

| Where | Button | What you get |
|---|---|---|
| Overview | **Export to Excel** | the totals and each merchant's position, for the period shown |
| YagoutPay payments | **Export to Excel** | every payment that matches the filters: order, merchant, customer phone, what they paid with, our reference and YagoutPay's, amount, status, payout, transfer reference |
| Payouts | **Export to Excel** / **Download the list to pay** | the payouts on the tab: amounts, accounts, who prepared and approved, transfer details |
| A payout | **Statement (Excel)** | the statement for the merchant: every payment, with the total |

To compare with YagoutPay's portal, use the **YagoutPay reference** column of the
payments file. Search on the *YagoutPay payments* tab finds an order reference
(#4F9K2Q), a customer phone, a merchant, or any of the references.

---

# Part 3 – Going live and testing

## Test mode

The page follows `YAGOUTPAY_BASE_URL` in `backend/.env`:

- **Sandbox address**: the page says *Test mode* and shows only payments made on
  YagoutPay's sandbox. No money moved, so nothing is to be transferred. Payouts,
  references and Excel files are marked as tests (`TEST_...`).
- **Live address**: only real payments show. Test payments can never be paid.

Restart the backend after changing the address. Payments from before 2026-12-30
(YagoutPay's old form) have no record of whether they were tests: they count as
tests, so they are never paid from here.

## Going live

1. Run `npm run db:setup` in `backend` (it adds the two payout tables and one column),
   then rebuild and restart both applications.
2. Give roles the flags (section 1.1), with a separate person to approve.
3. Check the merchants' account numbers: payouts are paid into them, and a merchant
   without one can't take online payments.

## Trying it out on the sandbox

1. Buy something in the web shop with YagoutPay. If you used *Buy now*, mark the
   order delivered as the merchant. The payment shows as **Due**.
2. Prepare with one user, approve with another, then record a transfer with a made-up
   reference (e.g. FT-TEST-0001).
3. Check the overview and the Excel files.
