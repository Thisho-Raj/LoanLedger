"""What-if simulation: compare the current projection against a scenario.

Pure: never touches stored records. Applying a result is a separate, explicit
API call.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date
from decimal import Decimal

from .dates import add_months, boundaries_after, months_between, period_index, step
from .money import ZERO, money
from .projection import ProjectionOptions, project
from .types import DisbursementEvent, LoanState, LoanTerms, ProjectionResult


@dataclass
class Scenario:
    new_emi: Decimal | None = None
    lump_sums: Sequence[tuple[date, Decimal]] = ()
    recurring_amount: Decimal | None = None
    recurring_every_periods: int = 1
    recurring_start: date | None = None
    recurring_end: date | None = None
    new_rate: Decimal | None = None
    rate_effective: date | None = None
    rate_change_policy: str | None = None  # adjust_tenure|adjust_emi
    prepayment_mode: str = "reduce_tenure"  # reduce_tenure|reduce_emi
    target_tenure_months: int | None = None  # remaining months from today
    target_closure_date: date | None = None


@dataclass
class Comparison:
    baseline: ProjectionResult
    scenario: ProjectionResult
    interest_saved: Decimal
    payment_saved: Decimal
    months_saved: int | None
    baseline_closure: date | None
    revised_closure: date | None
    baseline_emi: Decimal | None
    revised_emi: Decimal | None
    balance_series: list[dict] = field(default_factory=list)
    target_closure_used: date | None = None


def _recurring_dates(terms: LoanTerms, sc: Scenario, as_of: date) -> list[tuple[date, Decimal]]:
    if not sc.recurring_amount or sc.recurring_amount <= ZERO:
        return []
    start = max(sc.recurring_start or as_of, as_of)
    every = max(1, sc.recurring_every_periods)
    dues = boundaries_after(terms.repayment_start_date, terms.repayment_frequency, start - _day(), 1200)
    out = []
    for i, d in enumerate(dues):
        if sc.recurring_end and d > sc.recurring_end:
            break
        if i % every == 0:
            out.append((d, money(sc.recurring_amount)))
    return out


def _day():
    from datetime import timedelta

    return timedelta(days=1)


def simulate(
    terms: LoanTerms,
    state: LoanState,
    future_disbursements: Sequence[DisbursementEvent],
    scenario: Scenario,
    base_opts: ProjectionOptions | None = None,
) -> Comparison:
    base_opts = base_opts or ProjectionOptions()
    baseline = project(terms, state, future_disbursements, base_opts)

    as_of = state.date
    extras = [(d, money(a)) for d, a in scenario.lump_sums] + _recurring_dates(terms, scenario, as_of)

    maturity = scenario.target_closure_date
    if scenario.target_tenure_months:
        freq = terms.repayment_frequency
        next_k = period_index(terms.repayment_start_date, freq, as_of) + 1
        first_due = max(step(terms.repayment_start_date, freq, next_k), terms.repayment_start_date)
        maturity = add_months(first_due, scenario.target_tenure_months - 1)

    rate_overrides = []
    if scenario.new_rate is not None:
        rate_overrides.append((scenario.rate_effective or as_of, scenario.new_rate))

    keep_tenure = None
    if scenario.new_emi is not None:
        keep_tenure = False
    if maturity is not None:
        keep_tenure = True

    opts = ProjectionOptions(
        emi_override=scenario.new_emi if maturity is None else None,
        keep_tenure=keep_tenure,
        maturity_override=maturity,
        extra_payments=extras,
        rate_overrides=rate_overrides,
        rate_change_policy=scenario.rate_change_policy,
        reamortize_after_prepayment=scenario.prepayment_mode == "reduce_emi",
        start_cumulative_interest=base_opts.start_cumulative_interest,
        start_cumulative_principal=base_opts.start_cumulative_principal,
        base_emi=base_opts.base_emi,
    )
    result = project(terms, state, future_disbursements, opts)

    months_saved = None
    if baseline.closure_date and result.closure_date:
        if result.closure_date <= baseline.closure_date:
            months_saved = months_between(result.closure_date, baseline.closure_date)
        else:
            months_saved = -months_between(baseline.closure_date, result.closure_date)

    # Balance comparison series keyed by date (instalment dates of either plan).
    series: dict[date, dict] = {}
    for key, res in (("baseline", baseline), ("scenario", result)):
        for r in res.rows:
            series.setdefault(r.date, {"date": r.date})[key] = r.closing_principal
    ordered = [series[d] for d in sorted(series)]
    last = {"baseline": state.principal, "scenario": state.principal}
    for point in ordered:  # carry forward so both lines are continuous
        for key in ("baseline", "scenario"):
            if key in point:
                last[key] = point[key]
            else:
                point[key] = last[key]

    revised_emi = result.emi
    return Comparison(
        baseline=baseline,
        scenario=result,
        interest_saved=baseline.total_interest - result.total_interest,
        payment_saved=baseline.total_payment - result.total_payment,
        months_saved=months_saved,
        baseline_closure=baseline.closure_date,
        revised_closure=result.closure_date,
        baseline_emi=baseline.emi,
        revised_emi=revised_emi,
        balance_series=ordered,
        target_closure_used=maturity,
    )
