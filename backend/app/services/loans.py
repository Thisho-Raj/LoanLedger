"""Bridge between stored loans and the pure engine.

``build_inputs`` turns rows into engine events, ``recalculate`` replays the
ledger and refreshes derived caches, ``analyze`` produces every read model the
UI needs for one loan (summary, history, projection, due status).
"""

from __future__ import annotations

import uuid
from dataclasses import dataclass, field
from datetime import date, timedelta
from decimal import Decimal

from fastapi import HTTPException
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from ..engine import types as T
from ..engine.dates import months_between
from ..engine.interest import RateSchedule
from ..engine.ledger import replay
from ..engine.money import ZERO, money
from ..engine.projection import ProjectionOptions, original_plan, project, scheduled_emi
from ..engine.status import DueStatus, instalment_status
from ..models import InterestAccrualRecord, Loan, RepaymentTransaction


def today() -> date:
    return date.today()


def tidy_rate(r: Decimal) -> Decimal:
    """13.5000 → 13.5, 10.0000 → 10 (no exponent notation)."""
    r = r.normalize()
    return r.quantize(Decimal(1)) if r == r.to_integral_value() else r


def get_owned_loan(db: Session, user_id: uuid.UUID, loan_id: uuid.UUID, lock: bool = False) -> Loan:
    q = select(Loan).where(Loan.id == loan_id, Loan.user_id == user_id)
    if lock:
        q = q.with_for_update(of=Loan)
    loan = db.scalars(q).unique().first()
    if loan is None:
        raise HTTPException(404, "Loan not found")
    return loan


@dataclass
class EngineInputs:
    terms: T.LoanTerms
    disbursements: list[T.DisbursementEvent]
    payments: list[T.PaymentEvent]
    charges: list[T.ChargeEvent]
    capitalizations: list[T.CapitalizationEvent]
    upfront_fees: Decimal
    txn_by_ref: dict[str, RepaymentTransaction] = field(default_factory=dict)


def build_inputs(loan: Loan, extra_txn: RepaymentTransaction | None = None,
                 exclude_txn: uuid.UUID | None = None) -> EngineInputs:
    c = loan.config
    disb = [T.DisbursementEvent(d.disbursement_date, d.amount, str(d.id)) for d in loan.disbursements]
    first = min((d.date for d in disb), default=c.opening_balance_date or c.repayment_start_date)
    terms = T.LoanTerms(
        initial_rate=c.annual_rate,
        tenure_months=c.tenure_months,
        repayment_start_date=c.repayment_start_date,
        first_disbursement_date=first,
        interest_method=c.interest_method,
        accrual_basis=c.accrual_basis,
        day_count=c.day_count,
        compounding_frequency=c.compounding_frequency,
        repayment_method=c.repayment_method,
        repayment_frequency=c.repayment_frequency,
        emi_amount=c.emi_amount,
        moratorium_months=c.moratorium_months,
        moratorium_interest=c.moratorium_interest,
        capitalize_unpaid_interest=c.capitalize_unpaid_interest,
        capitalization_frequency=c.capitalization_frequency,
        allocation_order=tuple(c.payment_allocation_order),
        prepayment_policy=c.prepayment_policy,
        rate_change_policy=c.rate_change_policy,
        grace_days=c.grace_days,
        rate_changes=tuple((r.effective_date, r.annual_rate) for r in loan.rate_changes),
        opening_date=c.opening_balance_date,
        opening_principal=c.opening_principal or ZERO,
        opening_interest=c.opening_unpaid_interest or ZERO,
    )
    txns = [t for t in loan.transactions if t.status == "active" and t.id != exclude_txn]
    if extra_txn is not None:
        txns.append(extra_txn)
    payments, caps = [], []
    by_ref: dict[str, RepaymentTransaction] = {}
    for t in txns:
        ref = str(t.id) if t.id else "preview"
        by_ref[ref] = t
        if t.txn_type == T.CAPITALIZATION_TYPE:
            caps.append(T.CapitalizationEvent(t.txn_date, t.amount if t.amount > 0 else None, t.seq, ref))
        else:
            manual = t.allocation_mode == "manual"
            payments.append(T.PaymentEvent(
                t.txn_date, t.amount, t.txn_type, manual,
                t.manual_principal if manual else None,
                t.manual_interest if manual else None,
                t.manual_fees if manual else None,
                t.reported_principal_after, t.verification == "verified", t.seq, ref,
            ))
    charges = [T.ChargeEvent(ch.charge_date, ch.amount, ch.capitalized, ch.kind, str(ch.id))
               for ch in loan.charges if ch.status == "active"]
    return EngineInputs(terms, disb, payments, charges, caps, c.processing_fee + c.other_charges, by_ref)


def run_replay(inp: EngineInputs, as_of: date | None = None) -> T.LedgerResult:
    return replay(inp.terms, inp.disbursements, inp.payments, inp.charges, inp.capitalizations,
                  as_of=as_of, upfront_fees=inp.upfront_fees)


def recalculate(db: Session, loan: Loan) -> T.LedgerResult:
    """Replay the ledger and rewrite every derived cache for this loan."""
    db.flush()
    db.refresh(loan)
    inp = build_inputs(loan)
    res = run_replay(inp, as_of=max(today(), _last_event_date(inp)))

    rows_by_ref = {r.ref: r for r in res.rows if r.ref and r.kind in ("payment", "capitalization")}
    for t in loan.transactions:
        row = rows_by_ref.get(str(t.id)) if t.status == "active" else None
        if row is None:
            t.principal_component = t.interest_component = t.fees_component = t.excess_amount = ZERO
            t.interest_adjustment = t.reconciliation_adjustment = ZERO
            t.principal_before = t.principal_after = t.unpaid_interest_after = None
            excluded = t.status == "active" and inp.terms.opening_date and t.txn_date <= inp.terms.opening_date
            t.warnings = ["before_opening_balance"] if excluded else []
            continue
        t.principal_component = row.principal_component
        t.interest_component = row.interest_component
        t.fees_component = row.fees_component
        t.excess_amount = row.excess
        t.principal_before = row.principal_before
        t.principal_after = row.principal_after
        t.unpaid_interest_after = row.unpaid_interest_after
        t.interest_adjustment = row.interest_adjustment
        t.reconciliation_adjustment = row.reconciliation_adjustment
        t.warnings = list(row.warnings)

    db.execute(delete(InterestAccrualRecord).where(InterestAccrualRecord.loan_id == loan.id))
    db.add_all([
        InterestAccrualRecord(
            loan_id=loan.id, period_start=s.start, period_end=s.end, days=s.days,
            base_amount=money(s.base), annual_rate=s.rate, interest=s.interest.quantize(Decimal("0.000001")),
        )
        for s in res.accruals
    ])

    closed = _is_closed(res, inp)
    loan.status = "closed" if closed else "active"
    loan.closed_on = _closure_date(res) if closed else None
    return res


def _last_event_date(inp: EngineInputs) -> date:
    dates = [d.date for d in inp.disbursements if d.date <= today()]
    dates += [p.date for p in inp.payments] + [c.date for c in inp.charges] + [c.date for c in inp.capitalizations]
    return max(dates, default=today())


def _is_closed(res: T.LedgerResult, inp: EngineInputs) -> bool:
    if not res.started:
        return False
    future = any(d.date > today() for d in inp.disbursements)
    repaid = res.totals.principal_repaid > 0 or inp.terms.opening_date is not None
    return (not future and repaid and res.state.principal <= 0
            and money(max(res.state.accrued, ZERO)) <= 0 and money(res.state.fees_due) <= 0)


def _closure_date(res: T.LedgerResult) -> date | None:
    for r in reversed(res.rows):
        if r.kind == "payment" and r.principal_after == 0:
            return r.date
    return res.rows[-1].date if res.rows else None


# ---------------------------------------------------------------- analysis
@dataclass
class LoanAnalysis:
    loan: Loan
    inputs: EngineInputs
    ledger: T.LedgerResult
    plan: T.ProjectionResult
    projection: T.ProjectionResult
    due: list[DueStatus]
    scheduled_emi: Decimal | None
    metrics: dict


def analyze(loan: Loan, as_of: date | None = None) -> LoanAnalysis:
    as_of = as_of or today()
    inp = build_inputs(loan)
    led = run_replay(inp, as_of=max(as_of, _last_event_date(inp)))
    plan = original_plan(inp.terms, inp.disbursements)
    sched = scheduled_emi(inp.terms, inp.disbursements)
    c = loan.config

    opening_principal_repaid = c.opening_principal_repaid or ZERO
    opening_interest_paid = c.opening_interest_paid or ZERO
    cum_i = led.totals.interest_paid + opening_interest_paid
    cum_p = led.totals.principal_repaid + opening_principal_repaid

    future_disb = [d for d in inp.disbursements if d.date > led.state.date]
    if led.started:
        state = led.state
    else:
        first = min((d.date for d in inp.disbursements), default=as_of)
        state = T.LoanState(min(first - timedelta(days=1), as_of))
    projection = project(inp.terms, state, future_disb, ProjectionOptions(
        base_emi=sched.amount, start_cumulative_interest=cum_i, start_cumulative_principal=cum_p,
    ))

    plan_dues = [(r.date, r.payment) for r in plan.rows if r.kind in ("instalment", "moratorium_interest")]
    counted = [(p.date, p.amount) for p in inp.payments if p.txn_type in T.INSTALMENT_TYPES]
    if inp.terms.opening_date:
        counted = [x for x in counted if x[0] > inp.terms.opening_date]
    due = instalment_status(plan_dues, counted, as_of, inp.terms.grace_days)

    rates = RateSchedule.for_terms(inp.terms)
    principal_now = led.state.principal if led.started else ZERO
    disbursed = sum((d.amount for d in inp.disbursements if d.date <= as_of), ZERO)
    if inp.terms.opening_date and not disbursed:
        disbursed = money(loan.original_principal)
    progress_base = cum_p + principal_now
    progress = (cum_p / progress_base * 100) if progress_base > 0 else (Decimal(100) if loan.status == "closed" else ZERO)

    payments = [p for p in inp.payments if p.date <= as_of]
    avg_monthly = ZERO
    if payments:
        first_pay = min(p.date for p in payments)
        months = max(1, months_between(first_pay.replace(day=1), as_of.replace(day=1)) + 1)
        avg_monthly = money(sum((p.amount for p in payments), ZERO) / months)

    overdue = [d for d in due if d.status in ("overdue", "partial")]
    next_inst = next((r for r in projection.rows if r.kind in ("instalment", "moratorium_interest")), None)
    closed = loan.status == "closed"
    metrics = {
        "original_amount": money(loan.original_principal),
        "disbursed_total": money(disbursed),
        "outstanding_principal": money(principal_now),
        "accrued_interest": led.unpaid_interest if led.started else ZERO,
        "fees_due": money(led.state.fees_due) if led.started else ZERO,
        "current_rate": tidy_rate(rates.rate_on(as_of)),
        "scheduled_emi": sched.amount,
        "scheduled_emi_source": sched.source,
        "avg_monthly_repayment": avg_monthly,
        "principal_repaid": money(cum_p),
        "interest_paid": money(cum_i),
        "fees_paid": money(led.totals.fees_paid),
        "total_paid": money(led.totals.total_paid + opening_principal_repaid + opening_interest_paid),
        "interest_capitalized": money(led.totals.interest_capitalized),
        "excess_paid": money(led.totals.excess),
        "remaining_interest_estimate": ZERO if closed else money(projection.total_interest),
        "remaining_payment_estimate": ZERO if closed else money(projection.total_payment),
        "next_payment_date": None if closed or next_inst is None else next_inst.date,
        "next_payment_amount": None if closed or next_inst is None else next_inst.payment,
        "estimated_closure_date": loan.closed_on if closed else projection.closure_date,
        "progress_percent": progress.quantize(Decimal("0.1")),
        "overdue_count": len(overdue),
        "overdue_amount": money(sum((d.scheduled - d.paid for d in overdue), ZERO)),
        "warnings": sorted(set(projection.warnings)) if not closed else [],
        "verified_transactions": sum(1 for p in inp.payments if p.verified),
        "estimated_transactions": sum(1 for p in inp.payments if not p.verified),
    }
    return LoanAnalysis(loan, inp, led, plan, projection, due, sched.amount, metrics)
