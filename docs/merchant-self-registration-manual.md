# Merchant Self-Registration: User Manual

Businesses apply to sell on Gebeya from the web shop's **Sell on Gebeya** page
(`/store/sell`). Administrators decide, without a developer, what the
application form asks, which criteria an application must meet, and what
happens on its own. Reviewers work through the applications. What changed in
the code is in [MIGRATION.md](../MIGRATION.md#merchant-self-registration-marketplace--merchant-applications-registration-criteria-web-shop-storesell).

This manual has three parts:

- **Part 1 – Running self-registration** is for administrators (the form and
  the criteria) and reviewers (the applications).
- **Part 2 – Reference**: question types, tests, facts, statuses, permissions.
- **Part 3 – Testing on dev** is for developers and testers.

---

## How it works in one picture

```
 Applicant (web shop)                        Gebeya                           Staff
 ────────────────────                        ──────                           ─────
 Verifies the phone (SMS code)
 Fills the form, uploads documents ──► saved as a draft
 Submits ─────────────────────────► answers checked ─► criteria evaluated
                                       (the version in force)     │
                         ┌─────────────────────┼─────────────────────┐
                 fails a "decline" rule      needs a look         meets everything
                 (and decline on its own)        │            (and approve on its own)
                         ▼                       ▼                       ▼
                     DECLINED ◄─── decline ── IN REVIEW ── approve ──► APPROVED
                     (reasons, SMS)        ask for info ▲     │     (merchant + user,
                                               │        │     │      sign-in by SMS)
                                               ▼        │     ▼ two people approve
                                        INFO REQUESTED ─┘  AWAITING APPROVAL
                                        (applicant fixes,  (Merchants approvals)
                                         submits again)
```

---

# Part 1 – Running self-registration

## 1. One-time setup

### 1.1 Give people access

Two new modules appear on **Administration › Roles & permissions**:

| Module | View | Update |
|---|---|---|
| **Merchant applications** | the queue and each application (branch staff: their branch's) | ask for information, decline, approve, evaluate again, add notes |
| **Merchant registration form and criteria** | the form, criteria and settings | submit changes (they take effect once approved) |

Changes to the form and criteria, and reviewers' approvals, are decided in
**Marketplace › Merchants Approvals**, as other merchant changes: the checker
needs the *Merchants approvals* Update flag, and should also hold *Merchant
applications* View to open the application's answers and documents. Nobody
decides their own request.

### 1.2 The merchant user's role

An approval creates the merchant and, unless turned off, a **merchant user**:
the applicant, who signs in to the merchant portal with the phone they
verified. Its role is the one named under *Decisions & approval* (default
**Merchant**). Make sure that role exists and has what a merchant needs
(*Merchants* View/Create/Update, *Merchant dashboard* View). Administrator
roles are never offered.

### 1.3 Open registration

Nothing is accepted until an administrator publishes the form and criteria
with **Accept applications** on. The built-in template (version 0) is closed:

1. **Marketplace › Registration Criteria**.
2. Go through the tabs and adapt the template (sections 2–4).
3. *Decisions & approval* › **Accept applications** on.
4. **Submit for approval**, with a note. A second person approves it in
   *Merchants approvals*. From then on, the page is open.

The web shop's footer links to *Sell on Gebeya*; share `/store/sell` wherever
you recruit merchants.

---

## 2. The form

*Registration Criteria › Form.* Applicants answer one **section** per step,
then review and submit. Answers are saved as they type: they can stop and come
back with the same phone.

- **Sections**: add, rename, reorder, remove (empty ones only).
- **Questions**: add one of any type (Part 2), edit it in the side panel,
  reorder within the section, stop asking it (the eye) or remove it.

### Built-in questions

Seven questions become the merchant and its user. Their key and type are
fixed; you can reword and move them:

| Question | Becomes | Can be turned off / optional |
|---|---|---|
| Business name | the merchant name | no |
| Contact person's full name | the contact and the user's name | no |
| E-mail address | the contact e-mail and the user's e-mail | no |
| NIB account number | the account the merchant is paid into (7 + 12 digits) | yes |
| Nearest NIB branch | the merchant's branch (branch staff then see it) | yes |
| Shop logo | the merchant icon (one photo) | yes |
| Other contact details | the merchant's additional contact info | yes |

The applicant's verified phone is the contact phone and the user's sign-in
name; it is never asked.

### A question's settings

- **Question, help text, placeholder** in English and Amharic (Amharic falls
  back to English when empty; rows marked *No Amharic* need it).
- **Asked** / **Required**.
- **Show when**: asked only when earlier answers say so. Example: the VAT
  certificate *Show when* "Are you registered for VAT? — yes".
- **Required when**: an optional question that becomes required, e.g.
  "Number of employees" *Required when* "Estimated monthly sales is at least
  1,000,000".
- Type-specific limits: lengths and a pattern (text), smallest/largest and
  whole numbers (numbers), past/future dates, where choices come from and
  how many may be picked (choices), PDF/photo, number and size of files.
- **Note for reviewers**: shown next to the answer on the application, never
  to the applicant (what to check, where to verify it).

**Where choices come from.** Typed in the question, or kept where they are
managed: product categories, NIB branches, districts, or any **reference data
list** (*Administration › Reference data*). The template's *Region* uses the
`regions` list: add a list there (e.g. "Business sectors") and pick it in a
question, and applicants always see its current items, in both languages.

> A question's **key** is fixed once published: answers are stored under it.

---

## 3. The criteria

*Registration Criteria › Criteria.* Each **rule** is a requirement checked
when an application is submitted (and when a reviewer evaluates it again):

- **Requirement**: tests combined with **all of** / **any of** groups, nested
  up to four deep, each group can be turned around (**Not**).
- **Applies when** (optional): the rule is skipped for other applications.
- **When it is not met**: **Decline the application**, **Send it to a
  reviewer**, or **Nothing (points only)**.
- **Points when met**: add up to a score (when scoring is on).
- **The requirement in words** (English, Amharic) and **Show to applicants**:
  listed on *Sell on Gebeya* under *Requirements* and given as the reason when
  the application is declined for it. Turn it off for checks applicants should
  not see.

A test looks at an answer (*"Trade license expiry date is at least 30 days
from today"*) or at a **fact** the system looks up when the application is
submitted (*"The account number already belongs to a merchant — no"*). Facts
are listed in Part 2.

### Recipes

| You want | Rule |
|---|---|
| At least 6 months in business | *When did your business start operating?* **is at least … ago** 6 months · Decline |
| License valid for another month | *Trade license expiry date* **is at least … from today** 30 days · Decline |
| Only some regions | *Region* **is one of** Addis Ababa, Oromia · Decline |
| Never certain sectors | *What do you sell?* **includes none of** … · Decline |
| Companies need more sales | Applies when *Type of business* **is one of** PLC, Share company; requires *Estimated monthly sales* **is at least** 200,000 · Review |
| VAT certificate when VAT-registered | Better as a question: *Show when* VAT registered — yes, required |
| A second look at repeat applicants | Fact *Applications from this phone declined before* **is at most** 0 · Review |
| A bonus for a physical shop | *Do you have a physical shop? — yes* · Nothing, 20 points |
| TIN format | Better as the question's **pattern** `^\d{10}$` |

---

## 4. Decisions & approval

*Registration Criteria › Decisions & approval.*

- **Accept applications**, the page title, introduction and the message
  shown while closed.
- **Decline on its own**: an application failing a *Decline* rule (or under
  the decline score) is declined at once; the applicant sees the requirements
  not met (**Tell applicants why**). Off: a reviewer is advised to decline and
  decides.
- **Approve on its own**: an application meeting every rule (and the approval
  score) becomes a merchant at once. No one looks at its documents: keep
  *Review* rules for what needs a human eye.
- **Two people approve**: a reviewer's approval waits in *Merchants
  approvals* for a second person, who creates the merchant.
- **Days before a declined applicant may apply again** (0: at once).
- **Score**: on/off, **Decline below** (counts as failing a decline rule),
  **Approve on its own from** (below it a reviewer decides). The best possible
  score is shown.
- **What an approval creates**: merchant status (active or inactive),
  pay later (BNPL) on/off, the branch of applications naming none, whether to
  create the merchant user and its role.

Before an applicant submits an application their answers would see declined
on requirements they can see, they are told which ones and may correct a
mistake or submit anyway.

---

## 5. Test before you publish

*Registration Criteria › Test* runs the draft (unsaved changes included)
exactly as the server will: fill in answers, switch facts on and off, change
"today", and read the result: declined / approved on its own / to a reviewer,
the score, the answers that would stop the applicant from submitting, and each
rule with every test and the value it saw.

## 6. Publish (maker–checker) and history

**Submit for approval** shows what changes in words (questions and rules
added, removed or changed, settings before → after) and asks for a note. While
a change waits, the settings are read-only; once a second person approves it
in *Merchants approvals*, it is the new version. A change made from an older
version is refused at approval (reject it and submit again).

*History* lists every version with who made and approved it. **Compare**
shows the differences with the version in force; **Start a change from this
version** loads it into the editor (to roll back, submit it).

Each application keeps the version it was evaluated with. A reviewer's
**Evaluate again** applies the version in force and looks the facts up afresh.

---

## 7. Reviewing applications

*Marketplace › Merchant Applications* — tabs per status, search (reference,
business, contact, e-mail, phone) and an evaluation filter. Branch staff see
the applications that name their branch.

An application shows the answers by section (documents open in a new tab),
the **evaluation** (advice, score, every rule with the evidence of each test),
the facts looked up, the applicant and the **history**. Actions, while it is in
review:

| Action | Effect |
|---|---|
| **Approve** | With *two people approve*: to *Merchants approvals* (choose another branch, the status, BNPL; add a note). Without: the merchant and user are created now. |
| **Ask for information** | A message and the questions to update; the applicant gets an SMS, edits and submits again (evaluated again). |
| **Decline** | A reason written for the applicant (SMS and the application page). |
| **Evaluate again** | The version in force and fresh facts; the status does not change. |
| **Note** | On the history only, never shown to the applicant. |

An approval is refused, and nothing changes, if a merchant took the name or
account meanwhile, the role is missing, or the phone or e-mail already has a
Gebeya account; the reason is shown.

The checker in *Merchants approvals* sees the business, contact, account,
branch, evaluation, criteria not met and the reviewer's note, with a link to
the full application. Rejecting puts the application back in review with the
checker's reason on its history.

---

## 8. What applicants see and receive

- **Sell on Gebeya**: the introduction, requirements shown to applicants, the
  documents to prepare and how it works; English and Amharic (the language
  switch of the web shop).
- After verifying the phone: their application, its status and reference, the
  message of a reviewer, the reasons of a decline and when they may apply again.
- One open application per phone. After a decline (once the waiting time has
  passed) or a withdrawal they can start again; the previous answers are
  filled in (not the documents).
- **SMS** (English): received, information needed, approved (with the portal
  link, the phone to sign in with and a temporary password, changed at the
  first sign-in), declined.

---

## 9. Troubleshooting

| Symptom | Check |
|---|---|
| "We are not accepting new merchants" | *Accept applications* is off, or no version was published yet. |
| A choice question has no choices | Its source has no active items (categories, branches) or the reference data list is empty / not valid today. |
| "There is no role named …" when submitting settings or approving | Create the role or pick another under *Decisions & approval*. |
| An approval is refused | The reason names it: the name or account belongs to a merchant, or the phone/e-mail has an account (link that user on the *Branch* page, or turn off *Create the merchant user*). |
| No SMS arrives | The SMS gateway (`SMS_URL`). In development `ALLOW_SMS_BYPASS` writes them to the backend log, and an approved application shows *Show sign-in details* instead (see Part 3). Elsewhere, give the merchant user a new password under *Administration › Users › Reset password*. |
| A rule shows "Unknown question" | A question it tests was removed: change the rule first (the editor refuses to remove a question in use). |

---

# Part 2 – Reference

## Question types

| Type | Answer | Limits |
|---|---|---|
| Short text, Long text | text | shortest, longest (200 / 2000 by default), pattern + message |
| Phone number, E-mail, Web address | text, format checked | as text |
| Number, Amount (Birr) | number | smallest, largest, whole numbers (amounts: 0 or more) |
| Date | yyyy-mm-dd | any / today or earlier / today or later |
| One choice, Several choices | choice value(s) | source; fewest / most choices |
| Yes / no | yes or no | — |
| Tick box | ticked | required = must be ticked (e.g. accept the terms) |
| Document or photo upload | files | PDF and/or photos (JPEG, PNG, WebP; the type is read from the file, not its name), most files (≤ 10), largest file (≤ 10 MB) |

## Tests

An unanswered question meets only *is not answered* and the negative tests
(*is not*, *does not contain*, *is none of*, *includes none of*). Text compares
without regard to capitals or surrounding spaces.

| Answer | Tests |
|---|---|
| any | is answered, is not answered |
| text | is, is not, contains, does not contain, starts with, ends with, matches the pattern, has at least / at most … characters, is one of, is none of |
| number | equals, does not equal, is more than, is at least, is less than, is at most, is between |
| date | is before, is after, is between, is at least … ago, is less than … ago, is at least … from today, is less than … from today (days, months, years) |
| one choice | is one of, is none of |
| several choices | includes any of, includes all of, includes none of, has at least / at most |
| yes / no, tick box | — yes, — no |
| files | has at least / at most |

"Today" is the date in Addis Ababa (or the simulated business date, `ASOF_DATE`).

## Facts

| Fact | Kind |
|---|---|
| The account number already belongs to a merchant | yes/no |
| The business name is already used by a merchant | yes/no |
| The applicant's phone already has a staff or merchant account | yes/no |
| The e-mail is already used by a staff or merchant account | yes/no |
| The account number is linked to the applicant's phone in the NIB super app | yes/no |
| The applicant is already a Gebeya customer (borrowed or ordered) | yes/no |
| The applicant is listed as non-performing (NPL) | yes/no |
| Applications from this phone declined before | number |

## Statuses

| Status | Meaning |
|---|---|
| Draft | started, not submitted |
| In review | submitted; a reviewer decides |
| Information requested | back with the applicant |
| Awaiting approval | a reviewer approved; a second person decides |
| Approved | merchant (and user) created |
| Declined | on its own or by a reviewer |
| Withdrawn | by the applicant |

---

# Part 3 – Testing on dev

1. `backend/.env`: `ALLOW_SMS_BYPASS=true` (development only, for when there
   is no working SMS gateway). No SMS is sent: the web shop shows the sign-in
   code on screen, every SMS is written to the backend log, and an approved
   application shows *Test mode* with **Show sign-in details**, both on its page
   under *Merchant Applications* and to the applicant on `/store/sell`. Each
   press gives a new temporary password (the previous one stops working).
2. Apply the migration (`npm run db:setup` in `backend`), build and restart.
3. As an administrator, publish the template with *Accept applications* on;
   approve it as a second administrator.
4. Open `/store/sell`, verify any mobile number (e.g. 0912000001), fill the
   form and upload small PDFs / photos, submit.
5. Review it under *Merchant Applications*; approve, then approve again in
   *Merchants approvals* as the second administrator. Press **Show sign-in
   details** on the application (or on `/store/sell` as the applicant) and sign
   in at `/login` with that phone and temporary password; you then choose a
   new password.

Try a business started three months ago (warned, then declined with the
reason), an e-mail of an existing user (to a reviewer), and *Ask for
information* (the applicant updates and submits again).
