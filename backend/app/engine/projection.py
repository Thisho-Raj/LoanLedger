"""Future repayment projection from a known state.

Used for: the loan's projected schedule, the original plan (projection from
inception with no payments), the what-if simulator and the standalone calculator.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from . import formulas
from .dates import boundaries_after, period_index, step
from .interest import RateSchedule, accrue, interest_base
from .ledger import allocate
from .money import ZERO, clamp0, money
from .types import DisbursementEvent, LoanState, LoanTerms, ProjectedRow, ProjectionResult

MAX_PERIODS = 1200


@dataclass
class ProjectionOptions:
    emi_override: Decimal | None = None  # new instalment amount (tenure flexes)
    keep_tenure: bool | None = None  # None → from loan policy
    maturity_override: date | None = None  # target closure date
    extra_payments: Sequence[tuple[date, Decimal]] = ()  # principal prepayments
    rate_overrides: Sequence[tuple[date, Decimal]] = ()
    rate_change_policy: str | None = None  # None → loan's policy
    reamortize_after_prepayment: bool | None = None  # None → loan's prepayment policy
    start_cumulative_interest: Decimal = ZERO
    start_cumulative_principal: Decimal = ZERO
    max_periods: int = MAX_PERIODS
    base_emi: Decimal | None = None  # the loan's scheduled EMI (from original plan)


def _emi_for(terms: LoanTerms, state: LoanState, rate: Decimal, n_rem: int) -> Decimal:
    """Instalment that amortises current principal plus overdue interest over n_rem."""
    ppy = terms.periods_per_year
    r = formulas.periodic_rate(rate, ppy)
    overdue_interest = clamp0(money(clamp0(state.accrued)) - money(state.principal * r))
    return formulas.emi(state.principal + overdue_interest + money(state.fees_due), rate, max(1, n_rem), ppy)


def _flat_emi(terms: LoanTerms, state: LoanState, rate: Decimal) -> Decimal:
    return formulas.flat_emi(state.disbursed, rate, terms.tenure_months, terms.installments)


def project(
    terms: LoanTerms,
    state: LoanState,
    future_disbursements: Sequence[DisbursementEvent] = (),
    opts: ProjectionOptions | None = None,
) -> ProjectionResult:
    opts = opts or ProjectionOptions()
    as_of = state.date
    rates = RateSchedule.for_terms(terms, opts.rate_overrides)
    freq = terms.repayment_frequency
    anchor = terms.repayment_start_date
    method = terms.repayment_method
    rate_policy = opts.rate_change_policy or terms.rate_change_policy
    warnings: list[str] = []

    n_total = terms.installments
    maturity_k = n_total - 1
    if opts.maturity_override is not None:
        maturity_k = max(period_index(anchor, freq, opts.maturity_override), period_index(anchor, freq, as_of) + 1)
    maturity = step(anchor, freq, maturity_k)

    keep_tenure = opts.keep_tenure
    if keep_tenure is None:
        keep_tenure = opts.emi_override is None and (
            terms.prepayment_policy == "reduce_emi" or opts.maturity_override is not None
        )
    if opts.maturity_override is not None:
        keep_tenure = True
    reamortize_on_prepay = (
        opts.reamortize_after_prepayment
        if opts.reamortize_after_prepayment is not None
        else terms.prepayment_policy == "reduce_emi"
    )

    # Timeline: (date, priority, kind, value)
    timeline: list[tuple[date, int, str, object]] = []
    for d in future_disbursements:
        if d.date > as_of:
            timeline.append((d.date, 0, "disbursement", money(d.amount)))
    for d, amt in opts.extra_payments:
        if d > as_of and amt > ZERO:
            timeline.append((d, 3, "prepayment", money(amt)))
    for d in boundaries_after(anchor, freq, as_of, opts.max_periods):
        timeline.append((d, 2, "due", None))
    horizon = timeline[-1][0] if timeline else as_of
    cap_freq = terms.capitalization_schedule
    if cap_freq:
        for d in boundaries_after(anchor, cap_freq, as_of, opts.max_periods):
            if d > horizon:
                break
            timeline.append((d, 4, "auto_cap", "periodic"))
    mor_end = terms.moratorium_end
    if mor_end and terms.moratorium_interest == "capitalize" and mor_end > as_of:
        timeline.append((mor_end, 4, "auto_cap", "moratorium"))
    timeline.sort(key=lambda e: (e[0], e[1]))
    pending_disbursements = sum(1 for e in timeline if e[2] == "disbursement")

    s = state.copy()
    rows: list[ProjectedRow] = []
    cum_i = opts.start_cumulative_interest
    cum_p = opts.start_cumulative_principal
    tot_i = tot_p = tot_f = tot_pay = ZERO
    instalment_no = 0
    emi: Decimal | None = None
    first_emi: Decimal | None = None
    emi_rate: Decimal | None = None
    needs_recalc = True
    principal_part: Decimal | None = None
    closure: date | None = None
    neg_am_warned = False

    if method == "custom":
        amount = opts.emi_override or terms.emi_amount
        if amount:
            emi = money(amount)
            needs_recalc = False
    elif method == "fixed_emi" and not keep_tenure:
        # EMI the borrower actually pays; emi_rate is the rate that EMI was set for.
        if opts.emi_override or terms.emi_amount:
            emi = money(opts.emi_override or terms.emi_amount)  # type: ignore[arg-type]
            emi_rate = rates.rate_on(as_of)
        elif opts.base_emi:
            emi = money(opts.base_emi)
            emi_rate = terms.initial_rate
        needs_recalc = False

    def is_closed() -> bool:
        return s.principal <= ZERO and money(clamp0(s.accrued)) <= ZERO and money(s.fees_due) <= ZERO

    for d, _prio, kind, val in timeline:
        if is_closed() and pending_disbursements == 0 and s.disbursed > ZERO:
            break
        interest = accrue(interest_base(terms, s), s.date, d, terms, rates)
        s.accrued += interest
        s.date = d
        rate = rates.rate_on(d)
        opening = s.principal

        if kind == "disbursement":
            pending_disbursements -= 1
            s.principal += val  # type: ignore[operator]
            s.disbursed += val  # type: ignore[operator]
            needs_recalc = needs_recalc or keep_tenure or method == "equal_principal"
            rows.append(_row(0, d, "disbursement", opening, ZERO, ZERO, -val, ZERO, s, cum_i, cum_p, rate))  # type: ignore[operator]
            continue

        if kind == "auto_cap":
            amt = money(clamp0(s.accrued))
            if amt > ZERO:
                s.principal += amt
                s.accrued -= amt
                rows.append(_row(0, d, "capitalization", opening, ZERO, ZERO, -amt, ZERO, s, cum_i, cum_p, rate))
            continue

        if kind == "prepayment":
            amt = min(val, s.principal)  # type: ignore[type-var]
            if amt <= ZERO:
                continue
            s.principal -= amt
            cum_p += amt
            tot_p += amt
            tot_pay += amt
            if reamortize_on_prepay:
                needs_recalc = True
            if method == "equal_principal":
                needs_recalc = True
            rows.append(_row(0, d, "prepayment", opening, amt, ZERO, amt, ZERO, s, cum_i, cum_p, rate))
            continue

        # Due date.
        if s.principal <= ZERO and money(clamp0(s.accrued)) <= ZERO and money(s.fees_due) <= ZERO:
            continue
        if d < anchor:
            # Before repayments begin (moratorium / gap): interest-only if configured.
            in_moratorium = mor_end is not None and d <= mor_end
            if terms.moratorium_interest == "pay" and in_moratorium:
                due_i = money(clamp0(s.accrued))
                if due_i > ZERO:
                    s.accrued = ZERO
                    cum_i += due_i
                    tot_i += due_i
                    tot_pay += due_i
                    rows.append(_row(0, d, "moratorium_interest", opening, due_i, due_i, ZERO, ZERO, s, cum_i, cum_p, rate))
            continue

        k = period_index(anchor, freq, d)
        n_rem = max(1, maturity_k - k + 1)
        due_interest = money(clamp0(s.accrued))
        due_fees = money(s.fees_due)
        total_due = s.principal + due_interest + due_fees
        final_by_tenure = keep_tenure and k >= maturity_k

        if method == "equal_principal":
            if needs_recalc or principal_part is None:
                principal_part = money(s.principal / n_rem)
                needs_recalc = False
            planned = principal_part + due_interest + due_fees
            if k >= maturity_k:
                planned = total_due
        else:
            flat = terms.interest_method == "flat"
            if emi is None and flat and method == "fixed_emi":
                emi = _flat_emi(terms, s, rate)
                emi_rate = rate
                needs_recalc = False
            elif emi is None or (needs_recalc and keep_tenure and method == "fixed_emi" and not flat):
                emi = _emi_for(terms, s, rate, n_rem)
                emi_rate = rate
                needs_recalc = False
            elif (
                method == "fixed_emi"
                and not flat
                and emi_rate is not None
                and rate != emi_rate
                and (rate_policy == "adjust_emi" or keep_tenure)
            ):
                emi = _emi_for(terms, s, rate, n_rem)
                emi_rate = rate
            planned = emi
            if final_by_tenure:
                planned = total_due
            elif k >= maturity_k and total_due - emi <= max(Decimal(1), emi / 100):
                planned = total_due  # absorb rounding residue in the final instalment

        period_interest = money(interest_base(terms, s) * formulas.periodic_rate(rate, terms.periods_per_year))
        if planned < period_interest and not neg_am_warned:  # arrears alone are not negative amortisation
            warnings.append("instalment_below_interest")
            neg_am_warned = True

        payment = min(money(planned), total_due)
        payment = money(payment)
        alloc = allocate(payment, {"principal": s.principal, "interest": due_interest, "fees": due_fees},
                         terms.allocation_order, "emi")
        s.fees_due -= alloc.fees
        if alloc.interest >= due_interest:
            s.accrued = ZERO
        else:
            s.accrued -= alloc.interest
        s.principal -= alloc.principal
        instalment_no += 1
        cum_i += alloc.interest
        cum_p += alloc.principal
        tot_i += alloc.interest
        tot_p += alloc.principal
        tot_f += alloc.fees
        tot_pay += payment
        if first_emi is None:
            first_emi = payment
        rows.append(_row(instalment_no, d, "instalment", opening, payment, alloc.interest, alloc.principal,
                         alloc.fees, s, cum_i, cum_p, rate))
        if is_closed() and pending_disbursements == 0:
            closure = d
            break

    if closure is None and is_closed() and rows:
        closure = rows[-1].date
    if closure is None and not is_closed():
        warnings.append("not_repaid_within_horizon")

    if method in ("fixed_emi", "custom") and emi is not None:
        reported_emi = emi
    else:
        reported_emi = first_emi
    return ProjectionResult(
        rows=rows,
        emi=reported_emi,
        closure_date=closure,
        total_interest=tot_i,
        total_principal=tot_p,
        total_fees=tot_f,
        total_payment=tot_pay,
        remaining_principal=s.principal if not is_closed() else ZERO,
        warnings=warnings,
    )


def _row(index, d, kind, opening, payment, interest, principal, fees, s: LoanState, cum_i, cum_p, rate) -> ProjectedRow:
    return ProjectedRow(
        index=index,
        date=d,
        kind=kind,
        opening_principal=opening,
        payment=payment,
        interest=interest,
        principal=principal,
        fees=fees,
        closing_principal=s.principal,
        unpaid_interest=money(clamp0(s.accrued)),
        cumulative_interest=cum_i,
        cumulative_principal=cum_p,
        rate=rate,
    )


def original_plan(terms: LoanTerms, disbursements: Sequence[DisbursementEvent]) -> ProjectionResult:
    """The loan as planned: from inception (or opening balance), no actual payments."""
    if terms.opening_date is not None:
        st = LoanState(
            terms.opening_date,
            principal=money(terms.opening_principal),
            accrued=money(terms.opening_interest),
            disbursed=sum((d.amount for d in disbursements if d.date <= terms.opening_date), ZERO)
            or money(terms.opening_principal),
        )
        future = [d for d in disbursements if d.date > terms.opening_date]
        # The plan uses the loan's original rate path only.
        return project(terms.with_(rate_changes=()), st, future, ProjectionOptions(base_emi=terms.emi_amount))
    if not disbursements:
        return ProjectionResult([], None, None, ZERO, ZERO, ZERO, ZERO, ZERO, [])
    first = min(d.date for d in disbursements)
    st = LoanState(first - timedelta(days=1))
    return project(terms.with_(rate_changes=()), st, disbursements, ProjectionOptions(base_emi=terms.emi_amount))


@dataclass
class ScheduledEmi:
    amount: Decimal | None
    source: str  # configured|computed
    notes: list[str] = field(default_factory=list)


def scheduled_emi(terms: LoanTerms, disbursements: Sequence[DisbursementEvent]) -> ScheduledEmi:
    if terms.emi_amount:
        return ScheduledEmi(money(terms.emi_amount), "configured")
    plan = original_plan(terms, disbursements)
    return ScheduledEmi(plan.emi, "computed")
