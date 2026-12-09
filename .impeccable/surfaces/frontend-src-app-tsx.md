---
version: 1
slug: "frontend-src-app-tsx"
primary_target: "frontend/src/App.tsx"
related_targets: []
---

# LoanLedger web app (all authenticated screens + auth)

Scope: the whole SPA shell and its screens: Dashboard, My Loans, Loan details (tabs), Transactions, Calculator, Simulator, Analytics, Reports, Settings, sign-in/register. Visitor mode: Operate.

Audience & job: two friends tracking their own personal loans; quick phone checks (what is due, log a debit) and laptop sessions (statement splits, reports, simulations). Constraints: INR + Indian grouping, green = principal, amber = interest, red = overdue, light + dark, collapsible sidebar, restrained, no decorative gradients or gratuitous motion.

## Direction contract

THESIS: LoanLedger is a passbook that also knows the future. The past is printed line by line with a running balance; the future continues on the same page in lighter projection ink below a "today" perforation. It refuses the category default of floating KPI cards with sparklines and a blue accent.

OWN-WORLD: Navy cloth-cover shell (sidebar ~#1c3557, woven-cloth tint, cream-ink labels); pale cool passbook paper ground with faint ruled lines only inside ledger tables; blue-black ink text; teller-stamp violet-blue (#3b4fa0) for the verified stamp mark and primary actions; principal green #2f7d4a, interest amber #b7791f, overdue red #b83227. Public Sans throughout, tabular figures for every amount. Square-ish 6px radii, hairline rules, no glass, no gradients. Dark theme = the passbook read under a desk lamp at night: ink-navy ground, paper-tinted text.

STORY: The borrower sees what they owe, what it costs in interest, what is due next and when they will be debt-free; they record a payment in seconds, see it land as a passbook line, and trust which lines are bank-verified versus estimated.

FIRST VIEWPORT: Dashboard. Left: navy sidebar (logo, 8 nav items, collapse). Top bar: page title, date range/actions, notifications bell, theme toggle, "Record payment" primary. Row 1: one reversed navy plate with total outstanding + debt-free date + overall progress bar split green (repaid) / paper (remaining); beside it principal-repaid, interest-paid, accrued interest, fees as a plain figure list. Row 2: Upcoming & overdue EMIs list (overdue in red with label) and the outstanding-balance chart (solid actual, dashed projection after a "today" line). Below: loans as passbook rows with progress, then trends.

FORM: Passbook (my top-ranked grounded candidate, position 1 of 7), chosen by the user as IMPECCABLE'S PICK over the assigned Stamp Paper. seed:53b6191901718bef. Signature move: every ledger/schedule table is a passbook page: running balance column, a teller-stamp "Verified" mark on bank-verified lines vs a dotted "Estimated" note, and a perforated "Today" divider after which projected rows print in lighter ink.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance
