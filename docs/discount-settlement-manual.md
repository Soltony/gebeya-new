# Bank Discount Settlements: User Manual

When a **bank discount** applies to an order, the customer pays less and the
merchant receives less. The bank owes the merchant that difference.
**Marketplace › Discount Settlements** (`/admin/discount-settlements`) tracks every
discount the bank funds. It shows how much is owed to each merchant and
organises the payments, so that each discount is paid exactly once. What
changed in the code is in
[MIGRATION.md](../MIGRATION.md#bank-discount-settlements-marketplace--discount-settlements).

This manual has three parts:

- **Part 1 – Running settlements** is for the finance and business teams.
- **Part 2 – Reference**: statuses, figures, permissions, Excel files.
- **Part 3 – Testing on dev** is for developers and testers.

---

## How it works in one picture

```
 Customer orders            Gebeya                                  Bank staff
 ───────────────            ──────                                  ──────────
 Order with a bank   ──► discount recorded on the order line
 discount                    │
                             ▼
                      NOT DELIVERED YET ──order cancelled──► nothing owed
                             │ order delivered
                             ▼
                            DUE ◄────────────────────── voided ─────────┐
                             │ prepared (maker)                         │
                             ▼                                          │
                     AWAITING APPROVAL ── approved (a second person) ──►│
                             │                                  APPROVED, TO PAY
                             │                                          │ business team pays
                             │                                          │ from core banking,
                             │                                          ▼ records the FT
                             └──────────── voided ─────────────────── PAID
```

A **settlement** is one payment to one merchant. It covers every due discount
on that merchant's orders placed up to a **cut-off day**.

---

# Part 1 – Running settlements

## 1. One-time setup

### 1.1 Give people access

A new module, **Bank discount settlements**, appears on
**Administration › Roles & permissions**:

| Flag | Lets the person |
|---|---|
| **View** | open the page: the overview, the discounted purchases, the settlements and the Excel files |
| **Create** | prepare settlements (the *maker*) |
| **Approve** | approve settlements for payment (the *checker*), and void one still waiting for approval |
| **Update** | record the transfer once the money has been sent |
| **Delete** | void a settlement that has not been paid |

A typical setup:

- **Finance maker**: View, Create, Update, Delete.
- **Finance checker**: View, Approve.
- **Merchant** role: View (optional). Merchant users then see their own shop's
  figures and settlements, read only, and can download their statements.

Nobody approves a settlement they prepared, Super Admin included. Branch staff
see and prepare only for their branch's merchants.

### 1.2 Check the merchants' account numbers

A settlement copies the merchant's **account number** when it is prepared:
that is the account to pay into. Merchants without one are flagged *No account
number on file*. Add the account number on the merchant before preparing, or
the business team will not know where to send the money.

## 2. The settlement cycle

You choose the rhythm: daily, weekly or monthly. Each cycle has the same four
steps.

### Step 1 – See what is due (Overview tab)

The tiles show, for the period you choose (or all time):

- **Outstanding**: owed and not paid yet (due + awaiting approval + approved).
- **Due, not in a settlement**: delivered orders whose discount is in no
  settlement yet. This is what the next settlement will take.
- **Awaiting approval** and **Approved, to pay**: settlements on their way.
- **Paid**.
- **Not delivered yet**: these become due once delivered. They are not owed
  yet, because the order can still be cancelled.

The **By merchant** table shows each merchant's position. **Oldest due** is the
age of the oldest unpaid due discount: anything past 30 days shows in amber.
**By discount** shows what each bank discount campaign has cost.

### Step 2 – Prepare (maker)

Click **Prepare settlements** (or **Prepare** on a merchant's row).

1. **Orders placed up to and including**: the last day of the period, e.g.
   Sunday for a weekly run, or the last day of the month.
2. Tick the merchants to pay (all, by default). Check the warnings.
3. Optionally add a note, e.g. *Week 45 settlement*.
4. Click **Prepare N settlements**.

Gebeya creates one settlement per merchant, with a reference such as
**DS-261103-7F3K9Q**. A settlement takes every due discount of that merchant's
orders placed up to the cut-off day, so late deliveries from an earlier period
are included too. Orders delivered after you prepare go into the next
settlement, so nothing is missed.

### Step 3 – Approve (checker)

Open **Settlements › Awaiting approval**. Open each settlement to check its
orders and amount. Then tick the settlements and click **Approve**. To refuse
one, open it and click **Void**, giving the reason; its discounts become due
again.

### Step 4 – Pay, then record the transfer (business team)

1. Open **Settlements › Approved, to pay**. **Download the list to pay** gives
   an Excel file with each merchant, account number and amount.
2. Make each transfer from core banking.
3. Open the settlement in Gebeya and click **Record payment**. Enter:
   - the **transfer reference** (FT number), exactly as core banking prints it;
   - the **value date**;
   - the **account paid into** (the merchant's account, filled in for you).

The settlement is now **Paid**. The amount is fixed when the settlement is
prepared: transfer exactly that amount. If the amount must change, void the
settlement before paying and prepare it again.

## 3. How double payment is prevented

- A discount can be in **one** live settlement only. The database refuses a
  second one, even when two people prepare at the same moment.
- A **transfer reference** can be recorded on **one** settlement only.
- A paid settlement cannot be paid again or voided.
- A delivered order can no longer be moved back or cancelled, so a discount
  that is due stays due.
- Every step is in the audit trail (*Governance › Audit*): who prepared,
  approved, paid or voided, when, and the amounts.

## 4. Reports and Excel files

| Where | Button | What you get |
|---|---|---|
| Overview | **Export to Excel** | Summary, By merchant, By discount, for the period shown |
| Discounted purchases | **Export to Excel** | every bank discount that matches the filters: order, date, merchant, customer phone, channel, item, discount, amount, status, settlement, paid on, transfer reference |
| Settlements | **Export to Excel** / **Download the list to pay** | the settlements on the tab: amounts, accounts, who prepared and approved, payment details |
| A settlement | **Statement (Excel)** | the statement for the merchant: heading and every order line, with the total |

**Discounted purchases** filters by state (*Outstanding*, *Due*, *Paid*,
*Needs attention*…), merchant, discount and order dates. Search finds an order
reference (#AAA002), a customer phone, an item, a settlement or a transfer
reference.

## 5. When something needs attention

The overview shows a red **Needs attention** box in two cases:

- **An order in an unpaid settlement is no longer delivered.** The settlement
  cannot be approved or paid. Void it and prepare again; the order's discount
  becomes due again once the order is delivered.
- **A paid discount's order is no longer delivered** (cancelled after the
  payment). The amount shows as **to recover** on the merchant's row and on the
  settlement. Agree the recovery with the merchant outside Gebeya.

This application refuses to move a delivered order back, so these cases can only
come from the original Gebeya application, which works on the same database,
or from a direct database change.

---

# Part 2 – Reference

## Statuses of a bank discount

| Status | Meaning | Owed? |
|---|---|---|
| Not delivered yet | the order is waiting for the merchant or on its way | not yet |
| Due | delivered, in no settlement | yes |
| Awaiting approval | in a prepared settlement | yes |
| Approved, to pay | in an approved settlement | yes |
| Paid | in a paid settlement | paid |
| Order cancelled | the order was cancelled before delivery | no |

## Statuses of a settlement

| Status | Next |
|---|---|
| Awaiting approval | approve (another person) or void |
| Approved, to pay | record the payment, or void |
| Paid | final |
| Void | final; its discounts are due again |

## Figures

- **Outstanding** = Due + Awaiting approval + Approved, to pay.
- **Funded by the bank** = everything except cancelled orders.
- The **period** filters by the day an order was placed (Addis Ababa time). The
  *Awaiting approval* and *Approved, to pay* tiles count every settlement,
  whatever its period.
- Merchant discounts (funded by the shop) are not part of settlements.

---

# Part 3 – Testing on dev

1. Run `npm run db:setup` in `backend` (it adds the two settlement tables), then
   rebuild and restart the backend.
2. Give a role the *Bank discount settlements* flags (section 1.1), and a second
   user the Approve flag.
3. Create a bank discount (*Marketplace › Discounts*) and place an order that
   gets it. Mark the order delivered: the discount shows as **Due**.
4. Prepare with the first user, approve with the second, record a payment with
   any reference (e.g. FT-TEST-0001), and check the overview and the Excel
   files.
