import uuid
from datetime import datetime, timezone

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import schemas as S
from ..db import get_db
from ..engine.money import ZERO
from ..engine.projection import ProjectionOptions
from ..engine.simulator import Scenario, simulate
from ..models import (
    AuditLog,
    InterestAccrualRecord,
    InterestRateChange,
    Loan,
    LoanCharge,
    LoanConfiguration,
    LoanDisbursement,
    User,
)
from ..security import current_user
from ..services import audit
from ..services.analytics import analyze_all, loan_card
from ..services.loans import analyze, get_owned_loan, recalculate, tidy_rate, today
from .common import out

router = APIRouter(prefix="/loans", tags=["loans"])


def _validate_dates(cfg: S.LoanConfigIn, disb_dates: list) -> None:
    # Imported loans may have started repaying long before their opening balance date.
    start = min(disb_dates) if disb_dates else None
    if start and cfg.repayment_start_date < start:
        raise HTTPException(422, "Repayment start date cannot be before the first disbursement")


def loan_detail(a) -> dict:
    l = a.loan
    cfg = {k: getattr(l.config, k) for k in S.LoanConfigIn.model_fields}
    cfg["annual_rate"] = tidy_rate(cfg["annual_rate"])
    return {
        "id": l.id, "name": l.name, "category": l.category, "custom_category": l.custom_category,
        "lender_name": l.lender_name, "original_principal": l.original_principal, "status": l.status,
        "closed_on": l.closed_on, "archived_at": l.archived_at, "notes": l.notes,
        "created_at": l.created_at, "updated_at": l.updated_at,
        "config": cfg, "metrics": a.metrics,
        "maturity_instalments": a.inputs.terms.installments,
        "moratorium_end": a.inputs.terms.moratorium_end,
    }


def _loan_snapshot(loan: Loan) -> dict:
    return {**audit.snapshot(loan), "config": audit.snapshot(loan.config)}


@router.get("")
def list_loans(include_archived: bool = False, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return out([loan_card(a) for a in analyze_all(db, user.id, include_archived)])


@router.post("", status_code=201)
def create_loan(body: S.LoanCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _validate_dates(body.config, [d.disbursement_date for d in body.disbursements])
    loan = Loan(user_id=user.id, name=body.name.strip(), category=body.category,
                custom_category=body.custom_category, lender_name=body.lender_name.strip(),
                original_principal=body.original_principal, notes=body.notes)
    loan.config = LoanConfiguration(**body.config.model_dump())
    loan.disbursements = [LoanDisbursement(**d.model_dump()) for d in body.disbursements]
    db.add(loan)
    db.flush()
    recalculate(db, loan)
    audit.record(db, user.id, "loan", loan.id, "create", after=_loan_snapshot(loan))
    db.commit()
    return out(loan_detail(analyze(loan)), 201)


@router.get("/{loan_id}")
def get_loan(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return out(loan_detail(analyze(get_owned_loan(db, user.id, loan_id))))


@router.put("/{loan_id}")
def update_loan(loan_id: uuid.UUID, body: S.LoanUpdate, user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    _validate_dates(body.config, [d.disbursement_date for d in loan.disbursements])
    if sum((d.amount for d in loan.disbursements), ZERO) > body.original_principal:
        raise HTTPException(422, "Disbursements already exceed this principal")
    before = _loan_snapshot(loan)
    for k in ("name", "category", "custom_category", "lender_name", "original_principal", "notes"):
        setattr(loan, k, getattr(body, k))
    for k, v in body.config.model_dump().items():
        setattr(loan.config, k, v)
    recalculate(db, loan)
    audit.record(db, user.id, "loan", loan.id, "update", before, _loan_snapshot(loan))
    db.commit()
    return out(loan_detail(analyze(loan)))


@router.post("/{loan_id}/archive")
def archive(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    loan.archived_at = loan.archived_at or datetime.now(timezone.utc)
    audit.record(db, user.id, "loan", loan.id, "archive")
    db.commit()
    return out(loan_detail(analyze(loan)))


@router.post("/{loan_id}/unarchive")
def unarchive(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    loan.archived_at = None
    audit.record(db, user.id, "loan", loan.id, "unarchive")
    db.commit()
    return out(loan_detail(analyze(loan)))


@router.delete("/{loan_id}", status_code=204)
def delete_loan(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    audit.record(db, user.id, "loan", loan.id, "delete", before=_loan_snapshot(loan))
    db.delete(loan)
    db.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------- read models
@router.get("/{loan_id}/ledger")
def ledger(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = analyze(get_owned_loan(db, user.id, loan_id))
    return out({"rows": a.ledger.rows, "totals": a.ledger.totals})


@router.get("/{loan_id}/schedule")
def schedule(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    a = analyze(get_owned_loan(db, user.id, loan_id))
    history, cum_i, cum_p = [], a.loan.config.opening_interest_paid or ZERO, a.loan.config.opening_principal_repaid or ZERO
    n = 0
    for r in a.ledger.rows:
        if r.excluded or r.kind not in ("payment", "disbursement", "capitalization", "auto_capitalization", "opening"):
            continue
        cum_i += r.interest_component
        cum_p += r.principal_component
        if r.kind == "payment":
            n += 1
        history.append({
            "index": n if r.kind == "payment" else 0, "date": r.date, "kind": r.kind, "txn_type": r.txn_type,
            "description": r.description, "opening_principal": r.principal_before, "payment": r.amount if r.kind == "payment" else ZERO,
            "interest": r.interest_component, "principal": r.principal_component, "fees": r.fees_component,
            "closing_principal": r.principal_after, "unpaid_interest": r.unpaid_interest_after,
            "cumulative_interest": cum_i, "cumulative_principal": cum_p, "verified": r.verified, "rate": r.rate,
            "amount": r.amount, "ref": r.ref,
        })
    return out({
        "history": history,
        "projected": a.projection.rows,
        "due": a.due,
        "plan": {"emi": a.plan.emi, "closure_date": a.plan.closure_date, "total_interest": a.plan.total_interest,
                 "total_payment": a.plan.total_payment, "rows": a.plan.rows},
        "projection": {"emi": a.projection.emi, "closure_date": a.projection.closure_date,
                       "total_interest": a.projection.total_interest, "total_payment": a.projection.total_payment,
                       "remaining_principal": a.projection.remaining_principal, "warnings": a.projection.warnings},
        "as_of": today(),
    })


@router.get("/{loan_id}/accruals")
def accruals(loan_id: uuid.UUID, limit: int = Query(500, le=5000), user: User = Depends(current_user),
             db: Session = Depends(get_db)):
    get_owned_loan(db, user.id, loan_id)
    rows = db.scalars(select(InterestAccrualRecord).where(InterestAccrualRecord.loan_id == loan_id)
                      .order_by(InterestAccrualRecord.period_start.desc()).limit(limit))
    return out([{"start": r.period_start, "end": r.period_end, "days": r.days, "base": r.base_amount,
                 "rate": r.annual_rate, "interest": r.interest} for r in rows])


@router.get("/{loan_id}/audit")
def loan_audit(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id)
    ids = [str(loan.id)] + [str(x.id) for x in (*loan.disbursements, *loan.rate_changes, *loan.charges, *loan.transactions)]
    rows = db.scalars(select(AuditLog).where(AuditLog.user_id == user.id, AuditLog.entity_id.in_(ids))
                      .order_by(AuditLog.created_at.desc()).limit(500))
    return out([{"id": r.id, "entity_type": r.entity_type, "entity_id": r.entity_id, "action": r.action,
                 "before": r.before, "after": r.after, "created_at": r.created_at} for r in rows])


# ---------------------------------------------------------------- disbursements
def _child(items, child_id: uuid.UUID):
    for x in items:
        if x.id == child_id:
            return x
    raise HTTPException(404, "Not found")


def _check_disbursements(loan: Loan) -> None:
    total = sum((d.amount for d in loan.disbursements), ZERO)
    if total > loan.original_principal:
        raise HTTPException(422, "Total disbursements would exceed the sanctioned principal")
    first = min((d.disbursement_date for d in loan.disbursements), default=None)
    if first and loan.config.repayment_start_date < first and not loan.config.opening_balance_date:
        raise HTTPException(422, "The first disbursement cannot be after the repayment start date")


@router.get("/{loan_id}/disbursements", response_model=list[S.DisbursementOut])
def list_disbursements(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return get_owned_loan(db, user.id, loan_id).disbursements


@router.post("/{loan_id}/disbursements", response_model=S.DisbursementOut, status_code=201)
def add_disbursement(loan_id: uuid.UUID, body: S.DisbursementIn, user: User = Depends(current_user),
                     db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    d = LoanDisbursement(loan_id=loan.id, **body.model_dump())
    loan.disbursements.append(d)
    _check_disbursements(loan)
    recalculate(db, loan)
    audit.record(db, user.id, "disbursement", d.id, "create", after=audit.snapshot(d))
    db.commit()
    return d


@router.put("/{loan_id}/disbursements/{item_id}", response_model=S.DisbursementOut)
def update_disbursement(loan_id: uuid.UUID, item_id: uuid.UUID, body: S.DisbursementIn,
                        user: User = Depends(current_user), db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    d = _child(loan.disbursements, item_id)
    before = audit.snapshot(d)
    for k, v in body.model_dump().items():
        setattr(d, k, v)
    _check_disbursements(loan)
    recalculate(db, loan)
    audit.record(db, user.id, "disbursement", d.id, "update", before, audit.snapshot(d))
    db.commit()
    return d


@router.delete("/{loan_id}/disbursements/{item_id}", status_code=204)
def delete_disbursement(loan_id: uuid.UUID, item_id: uuid.UUID, user: User = Depends(current_user),
                        db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    d = _child(loan.disbursements, item_id)
    if len(loan.disbursements) == 1 and not loan.config.opening_balance_date:
        raise HTTPException(422, "A loan needs at least one disbursement")
    before = audit.snapshot(d)
    loan.disbursements.remove(d)
    db.delete(d)
    recalculate(db, loan)
    audit.record(db, user.id, "disbursement", item_id, "delete", before=before)
    db.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------- rate history
@router.get("/{loan_id}/rates", response_model=list[S.RateChangeOut])
def list_rates(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return get_owned_loan(db, user.id, loan_id).rate_changes


def _save_rate(db: Session, loan: Loan) -> None:
    try:
        recalculate(db, loan)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A rate change already exists on that date") from None


@router.post("/{loan_id}/rates", response_model=S.RateChangeOut, status_code=201)
def add_rate(loan_id: uuid.UUID, body: S.RateChangeIn, user: User = Depends(current_user),
             db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    if any(r.effective_date == body.effective_date for r in loan.rate_changes):
        raise HTTPException(409, "A rate change already exists on that date")
    r = InterestRateChange(loan_id=loan.id, **body.model_dump())
    loan.rate_changes.append(r)
    if loan.config.rate_type == "fixed":
        loan.config.rate_type = "floating"
    _save_rate(db, loan)
    audit.record(db, user.id, "rate_change", r.id, "create", after=audit.snapshot(r))
    db.commit()
    return r


@router.put("/{loan_id}/rates/{item_id}", response_model=S.RateChangeOut)
def update_rate(loan_id: uuid.UUID, item_id: uuid.UUID, body: S.RateChangeIn, user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    r = _child(loan.rate_changes, item_id)
    if any(x.effective_date == body.effective_date and x.id != r.id for x in loan.rate_changes):
        raise HTTPException(409, "A rate change already exists on that date")
    before = audit.snapshot(r)
    for k, v in body.model_dump().items():
        setattr(r, k, v)
    _save_rate(db, loan)
    audit.record(db, user.id, "rate_change", r.id, "update", before, audit.snapshot(r))
    db.commit()
    return r


@router.delete("/{loan_id}/rates/{item_id}", status_code=204)
def delete_rate(loan_id: uuid.UUID, item_id: uuid.UUID, user: User = Depends(current_user),
                db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    r = _child(loan.rate_changes, item_id)
    before = audit.snapshot(r)
    loan.rate_changes.remove(r)
    db.delete(r)
    recalculate(db, loan)
    audit.record(db, user.id, "rate_change", item_id, "delete", before=before)
    db.commit()
    return Response(status_code=204)


# ---------------------------------------------------------------- charges
@router.get("/{loan_id}/charges", response_model=list[S.ChargeOut])
def list_charges(loan_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    return get_owned_loan(db, user.id, loan_id).charges


@router.post("/{loan_id}/charges", response_model=S.ChargeOut, status_code=201)
def add_charge(loan_id: uuid.UUID, body: S.ChargeIn, user: User = Depends(current_user),
               db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    c = LoanCharge(loan_id=loan.id, **body.model_dump())
    loan.charges.append(c)
    recalculate(db, loan)
    audit.record(db, user.id, "charge", c.id, "create", after=audit.snapshot(c))
    db.commit()
    return c


@router.post("/{loan_id}/charges/{item_id}/reverse", response_model=S.ChargeOut)
def reverse_charge(loan_id: uuid.UUID, item_id: uuid.UUID, user: User = Depends(current_user),
                   db: Session = Depends(get_db)):
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    c = _child(loan.charges, item_id)
    if c.status == "reversed":
        raise HTTPException(409, "Charge already reversed")
    before = audit.snapshot(c)
    c.status = "reversed"
    c.reversed_at = datetime.now(timezone.utc)
    recalculate(db, loan)
    audit.record(db, user.id, "charge", c.id, "reverse", before, audit.snapshot(c))
    db.commit()
    return c


# ---------------------------------------------------------------- simulator
def _scenario(body: S.SimulationIn) -> Scenario:
    return Scenario(
        new_emi=body.new_emi, lump_sums=[(x.date, x.amount) for x in body.lump_sums],
        recurring_amount=body.recurring_amount, recurring_every_periods=body.recurring_every_periods,
        recurring_start=body.recurring_start, recurring_end=body.recurring_end, new_rate=body.new_rate,
        rate_effective=body.rate_effective, rate_change_policy=body.rate_change_policy,
        prepayment_mode=body.prepayment_mode, target_tenure_months=body.target_tenure_months,
        target_closure_date=body.target_closure_date,
    )


@router.post("/{loan_id}/simulate")
def simulate_loan(loan_id: uuid.UUID, body: S.SimulationIn, user: User = Depends(current_user),
                  db: Session = Depends(get_db)):
    """Read-only. Nothing is written."""
    a = analyze(get_owned_loan(db, user.id, loan_id))
    if a.loan.status == "closed":
        raise HTTPException(422, "This loan is closed; there is nothing left to simulate")
    for x in body.lump_sums:
        if x.date <= a.ledger.state.date:
            raise HTTPException(422, "Lump-sum dates must be in the future")
    future = [d for d in a.inputs.disbursements if d.date > a.ledger.state.date]
    m = a.metrics
    cmp_ = simulate(a.inputs.terms, a.ledger.state, future, _scenario(body), ProjectionOptions(
        base_emi=a.scheduled_emi, start_cumulative_interest=m["interest_paid"],
        start_cumulative_principal=m["principal_repaid"],
    ))
    return out({
        "baseline": {"emi": cmp_.baseline.emi, "closure_date": cmp_.baseline_closure,
                     "total_interest": cmp_.baseline.total_interest, "total_payment": cmp_.baseline.total_payment,
                     "instalments": cmp_.baseline.instalment_count, "warnings": cmp_.baseline.warnings},
        "scenario": {"emi": cmp_.revised_emi, "closure_date": cmp_.revised_closure,
                     "total_interest": cmp_.scenario.total_interest, "total_payment": cmp_.scenario.total_payment,
                     "instalments": cmp_.scenario.instalment_count, "warnings": cmp_.scenario.warnings,
                     "rows": cmp_.scenario.rows},
        "interest_saved": cmp_.interest_saved,
        "payment_saved": cmp_.payment_saved,
        "months_saved": cmp_.months_saved,
        "balance_series": cmp_.balance_series,
        "target_closure_date": cmp_.target_closure_used,
        "current": {"outstanding_principal": m["outstanding_principal"], "accrued_interest": m["accrued_interest"],
                    "rate": m["current_rate"], "scheduled_emi": a.scheduled_emi,
                    "tenure_months": a.loan.config.tenure_months,
                    "prepayment_policy": a.loan.config.prepayment_policy},
    })


@router.post("/{loan_id}/simulate/apply")
def apply_simulation(loan_id: uuid.UUID, body: S.ApplySimulationIn, user: User = Depends(current_user),
                     db: Session = Depends(get_db)):
    """Explicitly confirmed changes to the loan's terms (EMI, tenure, prepayment policy)."""
    loan = get_owned_loan(db, user.id, loan_id, lock=True)
    if body.emi_amount is None and body.tenure_months is None and body.prepayment_policy is None:
        raise HTTPException(422, "Nothing to apply")
    before = _loan_snapshot(loan)
    if body.emi_amount is not None:
        loan.config.emi_amount = body.emi_amount
    if body.tenure_months is not None:
        loan.config.tenure_months = body.tenure_months
    if body.prepayment_policy is not None:
        loan.config.prepayment_policy = body.prepayment_policy
    recalculate(db, loan)
    audit.record(db, user.id, "loan", loan.id, "apply_simulation", before, _loan_snapshot(loan))
    db.commit()
    return out(loan_detail(analyze(loan)))


