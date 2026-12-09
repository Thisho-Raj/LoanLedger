# 1. Requirements Analysis

LoanLedger is a **personal** loan tracker. It never moves money; it records what
the borrower did (or the bank reported) and projects what will happen next.

## Core problem

Borrowers usually know three things reliably: what they borrowed, what they paid,
and what the bank statement says. Everything else (interest split, outstanding
balance, closure date) is either *derived* or *reported by the bank*. The system
must therefore:

1. Treat the **event ledger** (disbursements, payments, charges, rate changes,
   capitalisations) as the source of truth.
2. **Derive** balances by replaying the ledger, never by mutating a balance field.
3. Let bank-statement figures **override** the model where they exist (verified
   transactions, reported balances) and show the difference.
4. Project the future from the derived current state, using the loan's terms.

## Functional areas & priority

| Priority | Area | Notes |
|---|---|---|
| P0 | Auth, data isolation | Every row is user-scoped. |
| P0 | Calculation engine | Pure, Decimal-only, independently tested. |
| P0 | Loans CRUD + configuration | Generic: method, frequency, moratorium, allocation order, policies. |
| P0 | Ledger: payments, disbursements, rates, charges, capitalisation | Edit/reverse with audit trail; idempotent creation. |
| P0 | Imported loans (opening balance) | Start replay from a known balance when history is missing. |
| P1 | Loan details page, amortisation schedule (actual + projected), due status | |
| P1 | Dashboard | Aggregates from per-loan replays. |
| P1 | Simulator, standalone calculator | Simulations are read-only unless explicitly applied. |
| P2 | Analytics, reports (CSV/PDF) | |
| P2 | Notifications (in-app) and preferences | |
| P2 | Export / restore / account deletion | |

## Ambiguities resolved

| Question | Decision |
|---|---|
| "Simple" vs "reducing balance" interest | Both charge interest only on outstanding principal. *Simple* never capitalises (even if configured) and always accrues daily; *reducing balance* follows the configured accrual basis and capitalisation flag. |
| What does "compound" mean for a loan? | Unpaid interest is capitalised automatically at each compounding boundary. Choosing `compound` *is* the explicit opt-in to capitalisation. |
| Flat-rate interest | Charged on total disbursed principal for as long as any principal is outstanding. |
| Late/overdue status | Computed by cumulative matching of instalment-type payments against scheduled instalments, with a per-loan grace period. |
| Reminder delivery | In-app notifications (bell + list). No email/SMS is sent; see README. |
| Processing fee / other charges at sanction | Stored on the loan's configuration, counted as fees paid up-front; not added to principal. Charges during the loan's life go in the charges ledger. |
| Imported loan history | Opening balance (principal + unpaid interest) at a date; optional historical totals for reporting. Events dated on/before the opening date are shown but do not affect balances. |
| Future-dated events | Payments and charges cannot be future-dated. Disbursements and rate changes can (planned tranches, announced rate resets) and are used in projections. |

## Non-functional

- Monetary values: `NUMERIC(18,2)` in Postgres, `Decimal` in Python, strings in JSON.
- Deterministic replays: same inputs → same balances.
- No financial values in application logs.
- Works on mobile widths (≥ 360 px).
