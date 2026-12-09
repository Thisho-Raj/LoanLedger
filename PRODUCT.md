# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
The owner and a friend, each with their own account, tracking their own personal loans (education, home, vehicle, personal). Used both on a phone for quick checks (what is due, log a payment just debited) and on a laptop for deeper sessions (entering bank-statement splits, reviewing reports, running prepayment simulations).

## Product Purpose
A private ledger for personal debt. It records what was actually borrowed and paid, derives every balance from that history, and projects what happens next, so the borrower always knows what they owe, what it is costing them in interest, and when they will be debt-free. Success: the numbers match the bank statement, and decisions about prepaying are made with real figures.

## Positioning
Balances are reproduced from a transaction ledger, never typed in. Bank-verified entries are distinguished from model estimates, and the gap between the two is shown rather than hidden.

## Operating Context
Indian borrowers by default: INR with Indian digit grouping (12,34,567.89), EMIs debited monthly by auto-debit (NACH), bank statements that list principal/interest splits, floating rates reset by lenders, education loans with moratoriums, Indian financial year (April–March) for tax-relevant interest totals. Sessions start after an EMI debit, a rate-change letter, or a bonus that could be prepaid.

## Capabilities and Constraints
- Multiple loans per user; categories education, personal, home, vehicle, business, custom.
- Ledger events: disbursements, payments of many types, charges/penalties, interest capitalisation, rate changes; edit and reverse with audit history.
- Imported loans start from an opening balance when history is missing.
- Amortisation schedule (actual vs projected), prepayment/what-if simulator, standalone calculator, analytics, CSV/PDF reports, in-app reminders.
- Never initiates banking transactions. Reminders are in-app only (no email/SMS).
- Stack (given in brief): React, TypeScript, Vite, Tailwind CSS, shadcn/ui, Recharts, React Hook Form, Zod; FastAPI + PostgreSQL backend.

## Brand Commitments
- Name: LoanLedger. No logo, fonts or palette exist.
- Semantic colour from the brief: green = principal repayment, amber = interest, red = overdue.
- Brief asks for a premium, clean, minimal fintech dashboard; restrained palette; no excessive gradients, unnecessary animation or clutter. Light and dark themes.

## Evidence on Hand
- Demo dataset via `python -m app.cli seed-demo` (four loans: home, education, car (closed), imported personal loan). It is illustrative, not real user data.
- No testimonials, customers or marketing claims exist; none may be invented.

## Product Principles
1. The ledger is the truth: every figure on screen is traceable to events.
2. Show the cost of debt plainly: interest is always visible next to principal.
3. Estimated versus verified is never ambiguous.
4. Nothing changes real records without an explicit confirmation.
5. Fast to check on a phone, thorough on a laptop.

## Accessibility & Inclusion
Colour semantics (green/amber/red) must never be the only signal: pair with labels, icons or text. Keyboard-operable throughout; WCAG 2.2 AA contrast in both themes.
