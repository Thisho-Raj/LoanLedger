"""API contracts. Money travels as decimal strings; dates as ISO yyyy-mm-dd."""

from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from ..engine import types as T
from ..models import CHARGE_KINDS, LOAN_CATEGORIES, PAYMENT_METHODS

MoneyIn = Annotated[Decimal, Field(ge=0, le=Decimal("999999999999.99"), decimal_places=2)]
PositiveMoney = Annotated[Decimal, Field(gt=0, le=Decimal("999999999999.99"), decimal_places=2)]
RateIn = Annotated[Decimal, Field(ge=0, le=100, decimal_places=4)]
Name = Annotated[str, Field(min_length=1, max_length=120)]
Short = Annotated[str, Field(max_length=200)]
LongText = Annotated[str, Field(max_length=5000)]


class ORM(BaseModel):
    model_config = ConfigDict(from_attributes=True)


# ---------------------------------------------------------------- auth
def _strong_password(v: str) -> str:
    if v.lower() == v or v.upper() == v or not any(c.isdigit() for c in v):
        raise ValueError("use upper- and lower-case letters and at least one digit")
    return v


class RegisterIn(BaseModel):
    email: EmailStr
    password: str = Field(min_length=10, max_length=256)
    display_name: str = Field(default="", max_length=100)

    @field_validator("password")
    @classmethod
    def strong(cls, v: str) -> str:
        return _strong_password(v)


class LoginIn(BaseModel):
    # Email, or a username created by an administrator (python -m app.cli create-user).
    email: str = Field(min_length=1, max_length=254)
    password: str = Field(min_length=1, max_length=256)


class ChangePasswordIn(BaseModel):
    current_password: str = Field(min_length=1, max_length=256)
    new_password: str = Field(min_length=10, max_length=256)

    @field_validator("new_password")
    @classmethod
    def strong(cls, v: str) -> str:
        return _strong_password(v)


class UserOut(ORM):
    id: uuid.UUID
    email: str
    display_name: str
    created_at: datetime


class MeOut(BaseModel):
    user: UserOut
    csrf_token: str


class PreferencesIO(ORM):
    currency: str = Field("INR", pattern=r"^[A-Z]{3}$")
    locale: str = Field("en-IN", max_length=16, pattern=r"^[A-Za-z]{2,3}(-[A-Za-z0-9]{2,8})*$")
    theme: Literal["system", "light", "dark"] = "system"
    reminder_days_before: int = Field(3, ge=0, le=30)
    notify_upcoming: bool = True
    notify_overdue: bool = True
    notify_rate_change: bool = True
    notify_milestones: bool = True
    notify_closure: bool = True


# ---------------------------------------------------------------- loans
class DisbursementIn(BaseModel):
    disbursement_date: date
    amount: PositiveMoney
    reference: Short = ""
    notes: LongText = ""


class DisbursementOut(ORM, DisbursementIn):
    id: uuid.UUID
    created_at: datetime


class LoanConfigIn(BaseModel):
    annual_rate: RateIn
    rate_type: Literal["fixed", "floating"] = "fixed"
    interest_method: Literal[T.INTEREST_METHODS] = "reducing_balance"  # type: ignore[valid-type]
    accrual_basis: Literal[T.ACCRUAL_BASES] = "monthly"  # type: ignore[valid-type]
    day_count: Literal[T.DAY_COUNTS] = "act_365"  # type: ignore[valid-type]
    compounding_frequency: Literal[T.CAPITALIZATION_FREQUENCIES] | None = None  # type: ignore[valid-type]
    repayment_method: Literal[T.REPAYMENT_METHODS] = "fixed_emi"  # type: ignore[valid-type]
    repayment_frequency: Literal["monthly", "quarterly", "half_yearly", "yearly", "fortnightly", "weekly"] = "monthly"
    tenure_months: int = Field(ge=1, le=600)
    emi_amount: PositiveMoney | None = None
    repayment_start_date: date
    emi_due_day: int | None = Field(None, ge=1, le=31)
    moratorium_months: int = Field(0, ge=0, le=120)
    moratorium_interest: Literal[T.MORATORIUM_TREATMENTS] = "accrue"  # type: ignore[valid-type]
    capitalize_unpaid_interest: bool = False
    capitalization_frequency: Literal[T.CAPITALIZATION_FREQUENCIES] | None = None  # type: ignore[valid-type]
    payment_allocation_order: list[Literal["fees", "interest", "principal"]] = ["fees", "interest", "principal"]
    prepayment_policy: Literal[T.PREPAYMENT_POLICIES] = "reduce_tenure"  # type: ignore[valid-type]
    rate_change_policy: Literal[T.RATE_CHANGE_POLICIES] = "adjust_tenure"  # type: ignore[valid-type]
    grace_days: int = Field(0, ge=0, le=60)
    processing_fee: MoneyIn = Decimal("0")
    other_charges: MoneyIn = Decimal("0")
    opening_balance_date: date | None = None
    opening_principal: MoneyIn | None = None
    opening_unpaid_interest: MoneyIn | None = None
    opening_principal_repaid: MoneyIn | None = None
    opening_interest_paid: MoneyIn | None = None

    @model_validator(mode="after")
    def check(self) -> LoanConfigIn:
        if sorted(self.payment_allocation_order) != ["fees", "interest", "principal"]:
            raise ValueError("payment_allocation_order must list fees, interest and principal once each")
        if self.repayment_method == "custom" and not self.emi_amount:
            raise ValueError("custom repayment needs an instalment amount (emi_amount)")
        if self.opening_balance_date is not None:
            if self.opening_principal is None:
                raise ValueError("an imported loan needs its outstanding principal at the opening date")
            if self.opening_balance_date > date.today():
                raise ValueError("opening balance date cannot be in the future")
        elif any(v is not None for v in (self.opening_principal, self.opening_unpaid_interest)):
            raise ValueError("opening balances need an opening_balance_date")
        if self.interest_method in ("flat", "simple") and self.capitalize_unpaid_interest:
            raise ValueError(f"{self.interest_method} interest never capitalises unpaid interest")
        if self.interest_method == "flat" and self.repayment_method == "equal_principal":
            raise ValueError("flat-rate loans use fixed or custom instalments")
        return self


class LoanBase(BaseModel):
    name: Name
    category: Literal[LOAN_CATEGORIES] = "personal"  # type: ignore[valid-type]
    custom_category: str | None = Field(None, max_length=60)
    lender_name: Short = ""
    original_principal: PositiveMoney
    notes: LongText = ""
    config: LoanConfigIn


class LoanCreate(LoanBase):
    disbursements: list[DisbursementIn] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def check_disbursements(self) -> LoanCreate:
        if not self.disbursements and self.config.opening_balance_date is None:
            raise ValueError("add at least one disbursement, or import the loan with an opening balance")
        total = sum((d.amount for d in self.disbursements), Decimal("0"))
        if total > self.original_principal:
            raise ValueError("disbursements exceed the sanctioned principal")
        return self


class LoanUpdate(LoanBase):
    pass


class RateChangeIn(BaseModel):
    effective_date: date
    annual_rate: RateIn
    reason: Short = ""


class RateChangeOut(ORM, RateChangeIn):
    id: uuid.UUID
    created_at: datetime


class ChargeIn(BaseModel):
    charge_date: date
    kind: Literal[CHARGE_KINDS]  # type: ignore[valid-type]
    amount: PositiveMoney
    capitalized: bool = False
    notes: LongText = ""

    @field_validator("charge_date")
    @classmethod
    def not_future(cls, v: date) -> date:
        if v > date.today():
            raise ValueError("charges cannot be future-dated")
        return v


class ChargeOut(ORM, ChargeIn):
    id: uuid.UUID
    status: str
    created_at: datetime

    @field_validator("charge_date")
    @classmethod
    def not_future(cls, v: date) -> date:  # stored rows are not re-validated
        return v


# ---------------------------------------------------------------- transactions
class TransactionBase(BaseModel):
    txn_date: date
    txn_type: Literal[T.TRANSACTION_TYPES]  # type: ignore[valid-type]
    amount: MoneyIn
    allocation_mode: Literal["auto", "manual"] = "auto"
    principal_component: MoneyIn | None = None
    interest_component: MoneyIn | None = None
    fees_component: MoneyIn | None = None
    reported_principal_after: MoneyIn | None = None
    payment_method: Literal[PAYMENT_METHODS] = "bank_transfer"  # type: ignore[valid-type]
    reference: Short = ""
    notes: LongText = ""

    @model_validator(mode="after")
    def check(self):
        if self.txn_date > date.today():
            raise ValueError("transactions cannot be future-dated")
        if self.txn_type != T.CAPITALIZATION_TYPE and self.amount <= 0:
            raise ValueError("payment amount must be positive")
        if self.allocation_mode == "manual":
            if self.txn_type == T.CAPITALIZATION_TYPE:
                raise ValueError("capitalisation has no principal/interest split")
            parts = [self.principal_component, self.interest_component, self.fees_component]
            if any(p is None for p in parts):
                raise ValueError("manual allocation needs principal, interest and fees components")
            if sum(parts) != self.amount:  # type: ignore[arg-type]
                raise ValueError(
                    f"components add up to {sum(parts)} but the payment is {self.amount}"  # type: ignore[arg-type]
                )
        return self

    @property
    def verification(self) -> str:
        return "verified" if self.allocation_mode == "manual" else "estimated"


class TransactionCreate(TransactionBase):
    loan_id: uuid.UUID
    allow_duplicate: bool = False


class TransactionUpdate(TransactionBase):
    expected_version: int = Field(ge=1)


class ReverseIn(BaseModel):
    reason: str = Field(min_length=3, max_length=300)


class TransactionOut(ORM):
    id: uuid.UUID
    loan_id: uuid.UUID
    loan_name: str = ""
    txn_date: date
    txn_type: str
    amount: Decimal
    allocation_mode: str
    verification: str
    principal_component: Decimal
    interest_component: Decimal
    fees_component: Decimal
    excess_amount: Decimal
    principal_before: Decimal | None
    principal_after: Decimal | None
    unpaid_interest_after: Decimal | None
    interest_adjustment: Decimal
    reconciliation_adjustment: Decimal
    reported_principal_after: Decimal | None
    payment_method: str
    reference: str
    notes: str
    status: str
    reversed_at: datetime | None
    reversal_reason: str | None
    version: int
    warnings: list[str]
    created_at: datetime
    updated_at: datetime


class TransactionPage(BaseModel):
    items: list[TransactionOut]
    total: int
    page: int
    page_size: int


class PreviewOut(BaseModel):
    principal_component: Decimal
    interest_component: Decimal
    fees_component: Decimal
    excess: Decimal
    principal_before: Decimal
    principal_after: Decimal
    unpaid_interest_after: Decimal
    interest_accrued: Decimal
    warnings: list[str]


# ---------------------------------------------------------------- simulator / calculator
class LumpSum(BaseModel):
    date: date
    amount: PositiveMoney


class SimulationIn(BaseModel):
    new_emi: PositiveMoney | None = None
    lump_sums: list[LumpSum] = Field(default_factory=list, max_length=50)
    recurring_amount: PositiveMoney | None = None
    recurring_every_periods: int = Field(1, ge=1, le=24)
    recurring_start: date | None = None
    recurring_end: date | None = None
    new_rate: RateIn | None = None
    rate_effective: date | None = None
    rate_change_policy: Literal["adjust_tenure", "adjust_emi"] | None = None
    prepayment_mode: Literal["reduce_tenure", "reduce_emi"] = "reduce_tenure"
    target_tenure_months: int | None = Field(None, ge=1, le=600)
    target_closure_date: date | None = None

    @model_validator(mode="after")
    def one_target(self):
        if self.target_tenure_months and self.target_closure_date:
            raise ValueError("choose a target tenure or a target closure date, not both")
        if self.new_emi and (self.target_tenure_months or self.target_closure_date):
            raise ValueError("a new EMI and a closure target conflict; pick one")
        return self


class ApplySimulationIn(BaseModel):
    emi_amount: PositiveMoney | None = None
    tenure_months: int | None = Field(None, ge=1, le=600)
    prepayment_policy: Literal["reduce_tenure", "reduce_emi"] | None = None
    confirm: Literal[True]


class CalcEmiIn(BaseModel):
    principal: PositiveMoney
    annual_rate: RateIn
    tenure_months: int = Field(ge=1, le=600)
    frequency: Literal["monthly", "quarterly", "half_yearly", "yearly"] = "monthly"
    interest_method: Literal["reducing_balance", "flat"] = "reducing_balance"
    repayment_method: Literal["fixed_emi", "equal_principal"] = "fixed_emi"


class CalcTenureIn(BaseModel):
    principal: PositiveMoney
    annual_rate: RateIn
    payment: PositiveMoney
    frequency: Literal["monthly", "quarterly", "half_yearly", "yearly"] = "monthly"


class CalcAffordIn(BaseModel):
    payment: PositiveMoney
    annual_rate: RateIn
    tenure_months: int = Field(ge=1, le=600)
    frequency: Literal["monthly", "quarterly", "half_yearly", "yearly"] = "monthly"


class CalcInterestIn(BaseModel):
    principal: PositiveMoney
    annual_rate: RateIn
    years: Annotated[Decimal, Field(gt=0, le=100)]
    compounding: Literal["daily", "monthly", "quarterly", "half_yearly", "yearly", "continuous"] = "yearly"
