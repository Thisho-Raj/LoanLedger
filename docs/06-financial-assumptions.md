# 6. Financial Calculation Assumptions

All arithmetic uses Python `Decimal` with 34 significant digits. Values are
rounded to 2 decimal places (`ROUND_HALF_UP`) only when they are **posted**
(a payment allocation, a capitalisation, a scheduled instalment). Accrued interest
is carried unrounded between postings so that rounding error never compounds.

## Notation

| Symbol | Meaning |
|---|---|
| `P` | Outstanding principal |
| `R` | Annual rate in percent (e.g. `9.5`) |
| `f` | Repayment periods per year (12 monthly, 4 quarterly, 2 half-yearly, 1 yearly, 26 fortnightly, 52 weekly) |
| `r` | Periodic rate `= R / (f × 100)`; for monthly loans `r = R / 1200` |
| `n` | Number of instalments |

## Instalment formulas

**Fixed EMI** (reducing balance): `EMI = P·r·(1+r)^n / ((1+r)^n − 1)`; if `r = 0`, `EMI = P / n`.
Rounded to 2 dp. The final instalment is adjusted so the balance closes at exactly 0.

**Equal principal**: each instalment repays `P₀ / n` principal (last one takes the
rounding remainder) plus the interest accrued for that period.

**Flat rate**: total interest `= P_disbursed × R/100 × tenure_years`;
`EMI = (P_disbursed + total interest) / n`.

**Custom**: the configured instalment amount is paid every period until closure.

**Tenure from payment `A`**: `n = −ln(1 − rP/A) / ln(1+r)`, rounded up; impossible
(reported as an error) when `A ≤ rP`.

**Principal from payment**: `P = A·((1+r)^n − 1) / (r·(1+r)^n)`.

**Effective annual rate** with `m` compounding periods: `(1 + R/(100m))^m − 1`.

## Interest accrual

Interest accrues between consecutive ledger events on the **interest base**:

| Method | Base | Capitalisation |
|---|---|---|
| `reducing_balance` | Outstanding principal | Only if `capitalize_unpaid_interest = true` |
| `simple` | Outstanding principal | Never. Always daily accrual. |
| `compound` | Outstanding principal (which grows by capitalised interest) | Automatic at every compounding boundary |
| `flat` | Total principal disbursed to date | Never; stops once principal is fully repaid |

**Daily accrual** (`accrual_basis = daily`):
`interest = base × R/100 × days / D`, where `D` depends on the day-count convention:

- `act_365` — `D = 365` always (Indian banks' default).
- `act_act` — `D = 365` or `366` by calendar year; a period spanning 31 Dec is
  split at the year boundary (leap years handled exactly).
- `act_360` — `D = 360`.

**Periodic accrual** (`accrual_basis = monthly`, i.e. per repayment period):
for each repayment period `[d_k, d_{k+1})` the interest is
`base × r × (days the base was outstanding in the period / days in the period)`.
For an unchanged balance over a full period this is exactly `base × r`, so a loan
paid on schedule reproduces the textbook EMI table. Mid-period changes
(prepayments, disbursements, rate changes) are pro-rated by days.

Period boundaries are anchored on the repayment start date and stepped by the
repayment frequency, keeping the anchor's day of month (31st → last day of
shorter months).

**Floating rates**: the rate in force on each day is the latest
`interest_rate_changes.effective_date ≤ day`, else the loan's initial rate.
Accrual segments are split at every rate change.

## Payment allocation

For automatic allocation the payment is applied in the loan's configured
`payment_allocation_order` (default `fees → interest → principal`), subject to
the transaction type:

| Type | Allocation |
|---|---|
| `emi`, `partial_payment`, `late_payment`, `lump_sum_prepayment`, `closure_payment` | Configured order |
| `additional_principal`, `principal_only` | Principal only |
| `interest_only` | Interest only |
| `fee_payment` | Fees/penalties only |

`Principal Repaid = Payment − Interest Paid − Fees Paid` (minus any excess).

- **Insufficient payment**: whatever is not covered stays as *unpaid interest* /
  *fees due*. It is **not** capitalised unless the configuration says so.
- **Overpayment**: any amount beyond all dues is recorded as `excess` (shown in the
  ledger and reports) and the loan closes.
- **Manual (bank statement) allocation**: the user enters principal, interest and
  fee components that must sum to the payment. If the bank's interest exceeds the
  model's accrued interest, unpaid interest floors at 0 and the difference is shown
  as an *interest adjustment*. An optional *reported outstanding principal after
  payment* resets the modelled principal to the bank's figure and records the
  reconciliation difference.

Transactions are flagged **verified** (from a bank statement) or **estimated**
(model-derived). Automatic allocation is always estimated.

## Balances

`New Principal = Previous Principal + Disbursements + Capitalised Interest + Capitalised Charges − Principal Repaid`

Same-day ordering: disbursements → charges → payments (by entry time) →
automatic capitalisation.

## Moratorium

The moratorium runs from the first disbursement for `moratorium_months`.
Treatment of interest accrued during it:

- `accrue` — kept as unpaid interest (collected first by later payments).
- `capitalize` — added to principal on the moratorium end date (common for
  education loans).
- `pay` — the projection schedules interest-only payments at each period
  boundary during the moratorium.

## Imported loans

When `opening_balance_date` is set, replay starts there with
`opening_principal` and `opening_unpaid_interest`. Events dated on or before that
date are displayed but excluded from balances. Optional `opening_principal_repaid`
and `opening_interest_paid` feed lifetime totals only.

## Projection (future schedule)

Starting from the replayed state *today*, the projection steps through the
remaining due dates up to the maturity date
(`repayment_start_date + (n − 1)` periods), applying planned future
disbursements and announced rate changes.

- Fixed EMI loans keep the scheduled EMI (configured `emi_amount`, else the EMI
  computed from the original terms) — tenure flexes — **unless**:
  - `prepayment_policy = reduce_emi`: the EMI is re-amortised over the remaining
    instalments (tenure fixed), or
  - the current rate differs from the initial rate and
    `rate_change_policy = adjust_emi`.
- An instalment never exceeds the total due; the last one is adjusted to close
  the loan exactly.
- If the EMI does not cover the period's interest (negative amortisation) a
  warning is returned. Projections stop after 1,200 periods.

## Instalment status

For each past due date the cumulative instalment-type payments
(`emi`, `partial_payment`, `late_payment`, `interest_only`, `closure_payment`) are
compared with the cumulative scheduled amounts (₹1 tolerance):

- `paid` — cumulative paid reached the cumulative schedule by `due + grace_days`;
- `paid_late` — reached later;
- `partial` — not reached, but something was paid towards it;
- `overdue` — nothing paid towards it and `today > due + grace_days`;
- `upcoming` — due date not yet passed.

Prepayments do not count toward instalments.

## Edge cases covered by tests

Zero-interest loans, insufficient payments, unpaid interest carry-forward,
overpayments, leap years (ACT/ACT), irregular payment dates, final instalment
adjustment, floating rate changes, multiple disbursements, moratorium
capitalisation, explicit capitalisation, reversal and re-replay.
