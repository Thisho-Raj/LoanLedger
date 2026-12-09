import uuid
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, Header, HTTPException, Query
from sqlalchemy import Select, and_, asc, desc, func, or_, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import schemas as S
from ..db import get_db
from ..models import AuditLog, Loan, RepaymentTransaction, User
from ..security import current_user
from ..services import audit
from ..services.loans import build_inputs, get_owned_loan, recalculate, run_replay
from .common import out

router = APIRouter(prefix="/transactions", tags=["transactions"])

SORTS = {
    "date": (RepaymentTransaction.txn_date, RepaymentTransaction.seq),
    "amount": (RepaymentTransaction.amount,),
    "type": (RepaymentTransaction.txn_type,),
    "loan": (Loan.name,),
    "principal": (RepaymentTransaction.principal_component,),
    "interest": (RepaymentTransaction.interest_component,),
}


def _to_out(t: RepaymentTransaction, loan_name: str) -> S.TransactionOut:
    o = S.TransactionOut.model_validate(t)
    o.loan_name = loan_name
    return o


def _apply_fields(t: RepaymentTransaction, body: S.TransactionBase) -> None:
    t.txn_date = body.txn_date
    t.txn_type = body.txn_type
    t.amount = body.amount
    t.allocation_mode = body.allocation_mode
    t.verification = body.verification
    manual = body.allocation_mode == "manual"
    t.manual_principal = body.principal_component if manual else None
    t.manual_interest = body.interest_component if manual else None
    t.manual_fees = body.fees_component if manual else None
    t.reported_principal_after = body.reported_principal_after
    t.payment_method = body.payment_method
    t.reference = body.reference.strip()
    t.notes = body.notes


def _check_date(loan: Loan, d: date) -> None:
    cfg = loan.config
    starts = [x.disbursement_date for x in loan.disbursements]
    if cfg.opening_balance_date:
        starts.append(cfg.opening_balance_date)
    if starts and d < min(starts):
        raise HTTPException(422, "Transaction date is before the loan began")


def _next_seq(loan: Loan) -> int:
    return max((t.seq for t in loan.transactions), default=0) + 1


@router.get("", response_model=S.TransactionPage)
def list_transactions(
    loan_id: uuid.UUID | None = None,
    txn_type: str | None = Query(None, pattern=r"^[a-z_]+$"),
    verification: Literal["estimated", "verified"] | None = None,
    status: Literal["active", "reversed", "all"] = "active",
    date_from: date | None = None,
    date_to: date | None = None,
    q: str | None = Query(None, max_length=100),
    sort: Literal["date", "amount", "type", "loan", "principal", "interest"] = "date",
    order: Literal["asc", "desc"] = "desc",
    page: int = Query(1, ge=1),
    page_size: int = Query(25, ge=1, le=200),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    stmt: Select = (select(RepaymentTransaction, Loan.name).join(Loan, Loan.id == RepaymentTransaction.loan_id)
                    .where(RepaymentTransaction.user_id == user.id, Loan.user_id == user.id))
    if loan_id:
        stmt = stmt.where(RepaymentTransaction.loan_id == loan_id)
    if txn_type:
        stmt = stmt.where(RepaymentTransaction.txn_type == txn_type)
    if verification:
        stmt = stmt.where(RepaymentTransaction.verification == verification)
    if status != "all":
        stmt = stmt.where(RepaymentTransaction.status == status)
    if date_from:
        stmt = stmt.where(RepaymentTransaction.txn_date >= date_from)
    if date_to:
        stmt = stmt.where(RepaymentTransaction.txn_date <= date_to)
    if q:
        like = f"%{q.replace('%', r'\%').replace('_', r'\_')}%"
        stmt = stmt.where(or_(RepaymentTransaction.reference.ilike(like), RepaymentTransaction.notes.ilike(like),
                              Loan.name.ilike(like), Loan.lender_name.ilike(like)))
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    direction = desc if order == "desc" else asc
    stmt = stmt.order_by(*[direction(c) for c in SORTS[sort]], desc(RepaymentTransaction.created_at))
    rows = db.execute(stmt.offset((page - 1) * page_size).limit(page_size)).all()
    return S.TransactionPage(items=[_to_out(t, name) for t, name in rows], total=total, page=page, page_size=page_size)


@router.post("/preview")
def preview(body: S.TransactionCreate, user: User = Depends(current_user), db: Session = Depends(get_db)):
    """Compute the split a transaction would get, without saving it."""
    loan = get_owned_loan(db, user.id, body.loan_id)
    _check_date(loan, body.txn_date)
    draft = RepaymentTransaction(id=None, seq=_next_seq(loan), status="active")
    _apply_fields(draft, body)
    res = run_replay(build_inputs(loan, extra_txn=draft), as_of=body.txn_date)
    row = next((r for r in reversed(res.rows) if r.ref == "preview"), None)
    db.expunge_all()  # the draft must never be flushed
    if row is None:
        raise HTTPException(422, "This date is on or before the imported opening balance")
    return out(S.PreviewOut(
        principal_component=row.principal_component, interest_component=row.interest_component,
        fees_component=row.fees_component, excess=row.excess, principal_before=row.principal_before,
        principal_after=row.principal_after, unpaid_interest_after=row.unpaid_interest_after,
        interest_accrued=row.interest_accrued, warnings=row.warnings,
    ))


@router.post("", status_code=201)
def create_transaction(
    body: S.TransactionCreate,
    idempotency_key: str | None = Header(None, alias="Idempotency-Key", max_length=64),
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if idempotency_key:
        existing = db.scalar(select(RepaymentTransaction).where(
            RepaymentTransaction.user_id == user.id, RepaymentTransaction.idempotency_key == idempotency_key))
        if existing is not None:
            return out(_to_out(existing, existing.loan.name), 200)

    loan = get_owned_loan(db, user.id, body.loan_id, lock=True)
    _check_date(loan, body.txn_date)
    if not body.allow_duplicate:
        dup = next((t for t in loan.transactions if t.status == "active" and t.txn_date == body.txn_date
                    and t.amount == body.amount and t.txn_type == body.txn_type), None)
        if dup is not None:
            raise HTTPException(409, {"code": "possible_duplicate", "existing_id": str(dup.id),
                                      "message": "A transaction with the same date, type and amount already exists."})
    t = RepaymentTransaction(user_id=user.id, loan_id=loan.id, seq=_next_seq(loan), idempotency_key=idempotency_key)
    _apply_fields(t, body)
    loan.transactions.append(t)
    try:
        recalculate(db, loan)
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "This submission was already recorded") from None
    audit.record(db, user.id, "transaction", t.id, "create", after=audit.snapshot(t))
    db.commit()
    return out(_to_out(t, loan.name), 201)


def _owned_txn(db: Session, user: User, txn_id: uuid.UUID) -> RepaymentTransaction:
    t = db.scalar(select(RepaymentTransaction).where(RepaymentTransaction.id == txn_id,
                                                     RepaymentTransaction.user_id == user.id))
    if t is None:
        raise HTTPException(404, "Transaction not found")
    return t


@router.get("/{txn_id}", response_model=S.TransactionOut)
def get_transaction(txn_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    t = _owned_txn(db, user, txn_id)
    return _to_out(t, t.loan.name)


@router.put("/{txn_id}")
def update_transaction(txn_id: uuid.UUID, body: S.TransactionUpdate, user: User = Depends(current_user),
                       db: Session = Depends(get_db)):
    t = _owned_txn(db, user, txn_id)
    loan = get_owned_loan(db, user.id, t.loan_id, lock=True)
    db.refresh(t)
    if t.status == "reversed":
        raise HTTPException(409, "Reversed transactions cannot be edited")
    if t.version != body.expected_version:
        raise HTTPException(409, "This transaction was changed elsewhere. Reload and try again.")
    _check_date(loan, body.txn_date)
    before = audit.snapshot(t)
    _apply_fields(t, body)
    t.version += 1
    recalculate(db, loan)
    audit.record(db, user.id, "transaction", t.id, "update", before, audit.snapshot(t))
    db.commit()
    return out(_to_out(t, loan.name))


@router.post("/{txn_id}/reverse")
def reverse_transaction(txn_id: uuid.UUID, body: S.ReverseIn, user: User = Depends(current_user),
                        db: Session = Depends(get_db)):
    t = _owned_txn(db, user, txn_id)
    loan = get_owned_loan(db, user.id, t.loan_id, lock=True)
    db.refresh(t)
    if t.status == "reversed":
        raise HTTPException(409, "Transaction already reversed")
    before = audit.snapshot(t)
    t.status = "reversed"
    t.reversed_at = datetime.now(timezone.utc)
    t.reversal_reason = body.reason
    t.version += 1
    recalculate(db, loan)
    audit.record(db, user.id, "transaction", t.id, "reverse", before, audit.snapshot(t))
    db.commit()
    return out(_to_out(t, loan.name))


@router.get("/{txn_id}/history")
def transaction_history(txn_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    _owned_txn(db, user, txn_id)
    rows = db.scalars(select(AuditLog).where(and_(AuditLog.user_id == user.id, AuditLog.entity_type == "transaction",
                                                  AuditLog.entity_id == str(txn_id))).order_by(AuditLog.created_at))
    return out([{"id": r.id, "action": r.action, "before": r.before, "after": r.after, "created_at": r.created_at}
                for r in rows])


