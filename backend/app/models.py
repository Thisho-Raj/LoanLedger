"""Database schema. Ledger tables are the source of truth; columns marked
"derived" are a cache rewritten by every recalculation."""

from __future__ import annotations

import uuid
from datetime import date, datetime, timezone
from decimal import Decimal

from sqlalchemy import (
    JSON,
    Boolean,
    CheckConstraint,
    Date,
    DateTime,
    ForeignKey,
    Index,
    Integer,
    Numeric,
    String,
    Text,
    UniqueConstraint,
    Uuid,
)
from sqlalchemy.orm import Mapped, mapped_column, relationship

from .db import Base
from .engine import types as T

Money = Numeric(18, 2)
Rate = Numeric(9, 4)


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def _in(col: str, values: tuple[str, ...]) -> str:
    return f"{col} IN ({', '.join(repr(v) for v in values)})"


class Timestamped:
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)


class User(Timestamped, Base):
    __tablename__ = "users"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(254), unique=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    display_name: Mapped[str] = mapped_column(String(100), nullable=False, default="")
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    failed_login_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    locked_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    preferences: Mapped[UserPreferences] = relationship(back_populates="user", cascade="all, delete-orphan", uselist=False)


class UserSession(Base):
    __tablename__ = "sessions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    token_hash: Mapped[str] = mapped_column(String(64), unique=True, nullable=False)
    csrf_token: Mapped[str] = mapped_column(String(64), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    last_seen_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
    user_agent: Mapped[str | None] = mapped_column(String(255))


class UserPreferences(Base):
    __tablename__ = "user_preferences"
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    currency: Mapped[str] = mapped_column(String(3), default="INR", nullable=False)
    locale: Mapped[str] = mapped_column(String(16), default="en-IN", nullable=False)
    theme: Mapped[str] = mapped_column(String(10), default="system", nullable=False)
    reminder_days_before: Mapped[int] = mapped_column(Integer, default=3, nullable=False)
    notify_upcoming: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify_overdue: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify_rate_change: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify_milestones: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    notify_closure: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, onupdate=utcnow)

    user: Mapped[User] = relationship(back_populates="preferences")
    __table_args__ = (
        CheckConstraint(_in("theme", ("system", "light", "dark")), name="ck_pref_theme"),
        CheckConstraint("reminder_days_before BETWEEN 0 AND 30", name="ck_pref_days"),
    )


LOAN_CATEGORIES = ("education", "personal", "home", "vehicle", "business", "custom")
LOAN_STATUSES = ("active", "closed")


class Loan(Timestamped, Base):
    __tablename__ = "loans"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    category: Mapped[str] = mapped_column(String(20), nullable=False, default="personal")
    custom_category: Mapped[str | None] = mapped_column(String(60))
    lender_name: Mapped[str] = mapped_column(String(120), nullable=False, default="")
    original_principal: Mapped[Decimal] = mapped_column(Money, nullable=False)
    status: Mapped[str] = mapped_column(String(10), default="active", nullable=False)  # derived from replay
    closed_on: Mapped[date | None] = mapped_column(Date)  # derived
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)

    config: Mapped[LoanConfiguration] = relationship(back_populates="loan", cascade="all, delete-orphan", uselist=False, lazy="joined")
    disbursements: Mapped[list[LoanDisbursement]] = relationship(cascade="all, delete-orphan", order_by="LoanDisbursement.disbursement_date")
    rate_changes: Mapped[list[InterestRateChange]] = relationship(cascade="all, delete-orphan", order_by="InterestRateChange.effective_date")
    charges: Mapped[list[LoanCharge]] = relationship(cascade="all, delete-orphan", order_by="LoanCharge.charge_date")
    transactions: Mapped[list[RepaymentTransaction]] = relationship(back_populates="loan", cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint(_in("category", LOAN_CATEGORIES), name="ck_loan_category"),
        CheckConstraint(_in("status", LOAN_STATUSES), name="ck_loan_status"),
        CheckConstraint("original_principal > 0", name="ck_loan_principal_pos"),
    )


class LoanConfiguration(Base):
    __tablename__ = "loan_configurations"
    loan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("loans.id", ondelete="CASCADE"), primary_key=True)
    annual_rate: Mapped[Decimal] = mapped_column(Rate, nullable=False)  # initial rate
    rate_type: Mapped[str] = mapped_column(String(10), default="fixed", nullable=False)
    interest_method: Mapped[str] = mapped_column(String(20), default="reducing_balance", nullable=False)
    accrual_basis: Mapped[str] = mapped_column(String(10), default="monthly", nullable=False)
    day_count: Mapped[str] = mapped_column(String(10), default="act_365", nullable=False)
    compounding_frequency: Mapped[str | None] = mapped_column(String(12))
    repayment_method: Mapped[str] = mapped_column(String(20), default="fixed_emi", nullable=False)
    repayment_frequency: Mapped[str] = mapped_column(String(12), default="monthly", nullable=False)
    tenure_months: Mapped[int] = mapped_column(Integer, nullable=False)
    emi_amount: Mapped[Decimal | None] = mapped_column(Money)
    repayment_start_date: Mapped[date] = mapped_column(Date, nullable=False)
    emi_due_day: Mapped[int | None] = mapped_column(Integer)
    moratorium_months: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    moratorium_interest: Mapped[str] = mapped_column(String(12), default="accrue", nullable=False)
    capitalize_unpaid_interest: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    capitalization_frequency: Mapped[str | None] = mapped_column(String(12))
    payment_allocation_order: Mapped[list[str]] = mapped_column(JSON, default=lambda: ["fees", "interest", "principal"], nullable=False)
    prepayment_policy: Mapped[str] = mapped_column(String(16), default="reduce_tenure", nullable=False)
    rate_change_policy: Mapped[str] = mapped_column(String(16), default="adjust_tenure", nullable=False)
    grace_days: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    processing_fee: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"), nullable=False)
    other_charges: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"), nullable=False)
    # Imported loans: replay starts from this known balance.
    opening_balance_date: Mapped[date | None] = mapped_column(Date)
    opening_principal: Mapped[Decimal | None] = mapped_column(Money)
    opening_unpaid_interest: Mapped[Decimal | None] = mapped_column(Money)
    opening_principal_repaid: Mapped[Decimal | None] = mapped_column(Money)
    opening_interest_paid: Mapped[Decimal | None] = mapped_column(Money)

    loan: Mapped[Loan] = relationship(back_populates="config")
    __table_args__ = (
        CheckConstraint(_in("rate_type", ("fixed", "floating")), name="ck_cfg_rate_type"),
        CheckConstraint(_in("interest_method", T.INTEREST_METHODS), name="ck_cfg_method"),
        CheckConstraint(_in("accrual_basis", T.ACCRUAL_BASES), name="ck_cfg_accrual"),
        CheckConstraint(_in("day_count", T.DAY_COUNTS), name="ck_cfg_daycount"),
        CheckConstraint(_in("repayment_method", T.REPAYMENT_METHODS), name="ck_cfg_repay_method"),
        CheckConstraint(_in("moratorium_interest", T.MORATORIUM_TREATMENTS), name="ck_cfg_moratorium"),
        CheckConstraint(_in("prepayment_policy", T.PREPAYMENT_POLICIES), name="ck_cfg_prepay"),
        CheckConstraint(_in("rate_change_policy", T.RATE_CHANGE_POLICIES), name="ck_cfg_ratepolicy"),
        CheckConstraint("annual_rate >= 0 AND annual_rate <= 100", name="ck_cfg_rate"),
        CheckConstraint("tenure_months > 0 AND tenure_months <= 600", name="ck_cfg_tenure"),
        CheckConstraint("moratorium_months >= 0", name="ck_cfg_mor_nonneg"),
        CheckConstraint("grace_days >= 0", name="ck_cfg_grace"),
    )


class LoanDisbursement(Timestamped, Base):
    __tablename__ = "loan_disbursements"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    loan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("loans.id", ondelete="CASCADE"), index=True, nullable=False)
    disbursement_date: Mapped[date] = mapped_column(Date, nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    reference: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    __table_args__ = (CheckConstraint("amount > 0", name="ck_disb_amount"),)


class InterestRateChange(Timestamped, Base):
    __tablename__ = "interest_rate_changes"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    loan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("loans.id", ondelete="CASCADE"), index=True, nullable=False)
    effective_date: Mapped[date] = mapped_column(Date, nullable=False)
    annual_rate: Mapped[Decimal] = mapped_column(Rate, nullable=False)
    reason: Mapped[str] = mapped_column(String(200), default="", nullable=False)
    __table_args__ = (
        UniqueConstraint("loan_id", "effective_date", name="uq_rate_change_date"),
        CheckConstraint("annual_rate >= 0 AND annual_rate <= 100", name="ck_rate_change_rate"),
    )


CHARGE_KINDS = ("penalty", "late_fee", "bounce_charge", "processing_fee", "legal", "insurance", "other")


class LoanCharge(Timestamped, Base):
    """Fees and penalties levied during the loan's life."""

    __tablename__ = "loan_charges"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    loan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("loans.id", ondelete="CASCADE"), index=True, nullable=False)
    charge_date: Mapped[date] = mapped_column(Date, nullable=False)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    capitalized: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(10), default="active", nullable=False)
    reversed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        CheckConstraint("amount > 0", name="ck_charge_amount"),
        CheckConstraint(_in("kind", CHARGE_KINDS), name="ck_charge_kind"),
        CheckConstraint(_in("status", ("active", "reversed")), name="ck_charge_status"),
    )


PAYMENT_METHODS = ("auto_debit", "bank_transfer", "upi", "cheque", "cash", "card", "other")


class RepaymentTransaction(Timestamped, Base):
    __tablename__ = "repayment_transactions"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    loan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("loans.id", ondelete="CASCADE"), index=True, nullable=False)
    seq: Mapped[int] = mapped_column(Integer, nullable=False)  # same-day ordering
    txn_date: Mapped[date] = mapped_column(Date, nullable=False)
    txn_type: Mapped[str] = mapped_column(String(30), nullable=False)
    amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    allocation_mode: Mapped[str] = mapped_column(String(10), default="auto", nullable=False)
    verification: Mapped[str] = mapped_column(String(10), default="estimated", nullable=False)
    # Bank-statement components (manual mode only).
    manual_principal: Mapped[Decimal | None] = mapped_column(Money)
    manual_interest: Mapped[Decimal | None] = mapped_column(Money)
    manual_fees: Mapped[Decimal | None] = mapped_column(Money)
    reported_principal_after: Mapped[Decimal | None] = mapped_column(Money)
    payment_method: Mapped[str] = mapped_column(String(20), default="bank_transfer", nullable=False)
    reference: Mapped[str] = mapped_column(String(100), default="", nullable=False)
    notes: Mapped[str] = mapped_column(Text, default="", nullable=False)
    status: Mapped[str] = mapped_column(String(10), default="active", nullable=False)
    reversed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    reversal_reason: Mapped[str | None] = mapped_column(String(300))
    idempotency_key: Mapped[str | None] = mapped_column(String(64))
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    # Derived by replay (cache).
    principal_component: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"), nullable=False)
    interest_component: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"), nullable=False)
    fees_component: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"), nullable=False)
    excess_amount: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"), nullable=False)
    principal_before: Mapped[Decimal | None] = mapped_column(Money)
    principal_after: Mapped[Decimal | None] = mapped_column(Money)
    unpaid_interest_after: Mapped[Decimal | None] = mapped_column(Money)
    interest_adjustment: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"), nullable=False)
    reconciliation_adjustment: Mapped[Decimal] = mapped_column(Money, default=Decimal("0"), nullable=False)
    warnings: Mapped[list[str]] = mapped_column(JSON, default=list, nullable=False)

    loan: Mapped[Loan] = relationship(back_populates="transactions")
    __table_args__ = (
        UniqueConstraint("user_id", "idempotency_key", name="uq_txn_idempotency"),
        CheckConstraint("amount >= 0", name="ck_txn_amount"),
        CheckConstraint(_in("txn_type", T.TRANSACTION_TYPES), name="ck_txn_type"),
        CheckConstraint(_in("allocation_mode", ("auto", "manual")), name="ck_txn_alloc"),
        CheckConstraint(_in("verification", ("estimated", "verified")), name="ck_txn_verif"),
        CheckConstraint(_in("payment_method", PAYMENT_METHODS), name="ck_txn_method"),
        CheckConstraint(_in("status", ("active", "reversed")), name="ck_txn_status"),
        Index("ix_txn_user_date", "user_id", "txn_date"),
        Index("ix_txn_loan_date", "loan_id", "txn_date", "seq"),
    )


class InterestAccrualRecord(Base):
    """Derived: per-segment interest accrual from the latest replay."""

    __tablename__ = "interest_accrual_records"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    loan_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("loans.id", ondelete="CASCADE"), index=True, nullable=False)
    period_start: Mapped[date] = mapped_column(Date, nullable=False)
    period_end: Mapped[date] = mapped_column(Date, nullable=False)
    days: Mapped[int] = mapped_column(Integer, nullable=False)
    base_amount: Mapped[Decimal] = mapped_column(Money, nullable=False)
    annual_rate: Mapped[Decimal] = mapped_column(Rate, nullable=False)
    interest: Mapped[Decimal] = mapped_column(Numeric(18, 6), nullable=False)


REMINDER_KINDS = ("upcoming_emi", "overdue", "rate_change", "milestone", "closure")


class Reminder(Base):
    """In-app notifications generated from loan state and preferences."""

    __tablename__ = "reminders"
    id: Mapped[uuid.UUID] = mapped_column(Uuid, primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    loan_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("loans.id", ondelete="CASCADE"), index=True)
    kind: Mapped[str] = mapped_column(String(20), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    message: Mapped[str] = mapped_column(String(500), nullable=False)
    due_date: Mapped[date | None] = mapped_column(Date)
    dedupe_key: Mapped[str] = mapped_column(String(200), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    read_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    __table_args__ = (
        UniqueConstraint("user_id", "dedupe_key", name="uq_reminder_dedupe"),
        CheckConstraint(_in("kind", REMINDER_KINDS), name="ck_reminder_kind"),
    )


class AuditLog(Base):
    __tablename__ = "audit_logs"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    entity_type: Mapped[str] = mapped_column(String(40), nullable=False)
    entity_id: Mapped[str | None] = mapped_column(String(64))
    action: Mapped[str] = mapped_column(String(40), nullable=False)
    before: Mapped[dict | None] = mapped_column(JSON)
    after: Mapped[dict | None] = mapped_column(JSON)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), default=utcnow, nullable=False)
    __table_args__ = (Index("ix_audit_entity", "entity_type", "entity_id"),)
