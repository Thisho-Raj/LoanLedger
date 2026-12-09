"""Full data export and restore for one user (JSON, versioned)."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from typing import Literal

from fastapi import HTTPException
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import delete
from sqlalchemy.orm import Session

from .. import schemas as S
from ..engine import types as T
from ..models import (
    CHARGE_KINDS,
    LOAN_CATEGORIES,
    PAYMENT_METHODS,
    InterestRateChange,
    Loan,
    LoanCharge,
    LoanConfiguration,
    LoanDisbursement,
    Reminder,
    RepaymentTransaction,
    User,
    UserPreferences,
)
from .analytics import load_loans
from .audit import _plain
from .loans import recalculate

FORMAT = "loanledger-backup"
VERSION = 1

_TXN_FIELDS = (
    "seq", "txn_date", "txn_type", "amount", "allocation_mode", "verification", "manual_principal",
    "manual_interest", "manual_fees", "reported_principal_after", "payment_method", "reference", "notes",
    "status", "reversed_at", "reversal_reason", "version",
)
_CFG_FIELDS = tuple(S.LoanConfigIn.model_fields)


def export_user(db: Session, user: User) -> dict:
    prefs = db.get(UserPreferences, user.id)
    loans = []
    for l in load_loans(db, user.id, include_archived=True):
        loans.append({
            "name": l.name, "category": l.category, "custom_category": l.custom_category,
            "lender_name": l.lender_name, "original_principal": l.original_principal, "notes": l.notes,
            "archived_at": l.archived_at, "created_at": l.created_at,
            "config": {f: getattr(l.config, f) for f in _CFG_FIELDS},
            "disbursements": [{"disbursement_date": d.disbursement_date, "amount": d.amount,
                               "reference": d.reference, "notes": d.notes} for d in l.disbursements],
            "rate_changes": [{"effective_date": r.effective_date, "annual_rate": r.annual_rate, "reason": r.reason}
                             for r in l.rate_changes],
            "charges": [{"charge_date": c.charge_date, "kind": c.kind, "amount": c.amount,
                         "capitalized": c.capitalized, "notes": c.notes, "status": c.status} for c in l.charges],
            "transactions": [{f: getattr(t, f) for f in _TXN_FIELDS}
                             for t in sorted(l.transactions, key=lambda t: (t.txn_date, t.seq))],
        })
    return _plain({
        "format": FORMAT, "version": VERSION, "exported_at": datetime.now(timezone.utc),
        "profile": {"display_name": user.display_name},
        "preferences": S.PreferencesIO.model_validate(prefs).model_dump() if prefs else None,
        "loans": loans,
    })


# --- restore validation (strict, server-side) ---------------------------------
class _TxnIn(BaseModel):
    seq: int = Field(ge=0)
    txn_date: date
    txn_type: Literal[T.TRANSACTION_TYPES]  # type: ignore[valid-type]
    amount: Decimal = Field(ge=0)
    allocation_mode: Literal["auto", "manual"] = "auto"
    verification: Literal["estimated", "verified"] = "estimated"
    manual_principal: Decimal | None = None
    manual_interest: Decimal | None = None
    manual_fees: Decimal | None = None
    reported_principal_after: Decimal | None = None
    payment_method: Literal[PAYMENT_METHODS] = "bank_transfer"  # type: ignore[valid-type]
    reference: str = Field("", max_length=100)
    notes: str = Field("", max_length=5000)
    status: Literal["active", "reversed"] = "active"
    reversed_at: datetime | None = None
    reversal_reason: str | None = Field(None, max_length=300)
    version: int = 1


class _ChargeIn(BaseModel):
    charge_date: date
    kind: Literal[CHARGE_KINDS]  # type: ignore[valid-type]
    amount: Decimal = Field(gt=0)
    capitalized: bool = False
    notes: str = ""
    status: Literal["active", "reversed"] = "active"


class _LoanIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    category: Literal[LOAN_CATEGORIES]  # type: ignore[valid-type]
    custom_category: str | None = None
    lender_name: str = ""
    original_principal: Decimal = Field(gt=0)
    notes: str = ""
    archived_at: datetime | None = None
    config: S.LoanConfigIn
    disbursements: list[S.DisbursementIn] = []
    rate_changes: list[S.RateChangeIn] = []
    charges: list[_ChargeIn] = []
    transactions: list[_TxnIn] = []


class _BackupIn(BaseModel):
    format: str
    version: int
    preferences: S.PreferencesIO | None = None
    loans: list[_LoanIn] = Field(max_length=500)


def restore_user(db: Session, user: User, payload: dict) -> int:
    try:
        data = _BackupIn.model_validate(payload)
    except ValidationError as e:
        raise HTTPException(422, f"Backup file is not valid: {e.errors()[0]['msg']}") from None
    if data.format != FORMAT or data.version > VERSION:
        raise HTTPException(422, "Unrecognised backup format or a newer version")

    db.execute(delete(Reminder).where(Reminder.user_id == user.id))
    db.execute(delete(Loan).where(Loan.user_id == user.id))
    if data.preferences:
        prefs = db.get(UserPreferences, user.id) or UserPreferences(user_id=user.id)
        for k, v in data.preferences.model_dump().items():
            setattr(prefs, k, v)
        db.add(prefs)

    for li in data.loans:
        loan = Loan(id=uuid.uuid4(), user_id=user.id, name=li.name, category=li.category,
                    custom_category=li.custom_category, lender_name=li.lender_name,
                    original_principal=li.original_principal, notes=li.notes, archived_at=li.archived_at)
        loan.config = LoanConfiguration(**li.config.model_dump())
        loan.disbursements = [LoanDisbursement(**d.model_dump()) for d in li.disbursements]
        loan.rate_changes = [InterestRateChange(**r.model_dump()) for r in li.rate_changes]
        loan.charges = [LoanCharge(**c.model_dump()) for c in li.charges]
        loan.transactions = [RepaymentTransaction(user_id=user.id, **t.model_dump()) for t in li.transactions]
        db.add(loan)
        db.flush()
        recalculate(db, loan)
    return len(data.loans)
