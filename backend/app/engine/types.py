"""Engine input/output types. Plain dataclasses: no ORM, no I/O."""

from __future__ import annotations

import math
from dataclasses import dataclass, field, replace
from datetime import date
from decimal import Decimal

from .dates import MONTH_STEP, PERIODS_PER_YEAR, add_months
from .money import ZERO

INTEREST_METHODS = ("reducing_balance", "flat", "simple", "compound")
ACCRUAL_BASES = ("daily", "monthly")
DAY_COUNTS = ("act_365", "act_act", "act_360")
REPAYMENT_METHODS = ("fixed_emi", "equal_principal", "custom")
MORATORIUM_TREATMENTS = ("accrue", "capitalize", "pay")
PREPAYMENT_POLICIES = ("reduce_tenure", "reduce_emi")
RATE_CHANGE_POLICIES = ("adjust_tenure", "adjust_emi")
CAPITALIZATION_FREQUENCIES = ("monthly", "quarterly", "half_yearly", "yearly")
ALLOCATION_BUCKETS = ("fees", "interest", "principal")

PAYMENT_TYPES = (
    "emi",
    "partial_payment",
    "additional_principal",
    "lump_sum_prepayment",
    "interest_only",
    "principal_only",
    "late_payment",
    "fee_payment",
    "closure_payment",
)
# Non-payment ledger entries stored alongside payments.
CAPITALIZATION_TYPE = "interest_capitalization"
TRANSACTION_TYPES = PAYMENT_TYPES + (CAPITALIZATION_TYPE,)

# Payment types that count toward scheduled instalments.
INSTALMENT_TYPES = ("emi", "partial_payment", "late_payment", "interest_only", "closure_payment")
PREPAYMENT_TYPES = ("additional_principal", "lump_sum_prepayment", "principal_only")


@dataclass(frozen=True)
class LoanTerms:
    initial_rate: Decimal
    tenure_months: int
    repayment_start_date: date
    first_disbursement_date: date
    interest_method: str = "reducing_balance"
    accrual_basis: str = "monthly"
    day_count: str = "act_365"
    compounding_frequency: str | None = None
    repayment_method: str = "fixed_emi"
    repayment_frequency: str = "monthly"
    emi_amount: Decimal | None = None
    moratorium_months: int = 0
    moratorium_interest: str = "accrue"
    capitalize_unpaid_interest: bool = False
    capitalization_frequency: str | None = None
    allocation_order: tuple[str, ...] = ("fees", "interest", "principal")
    prepayment_policy: str = "reduce_tenure"
    rate_change_policy: str = "adjust_tenure"
    grace_days: int = 0
    rate_changes: tuple[tuple[date, Decimal], ...] = ()
    opening_date: date | None = None
    opening_principal: Decimal = ZERO
    opening_interest: Decimal = ZERO

    @property
    def periods_per_year(self) -> int:
        return PERIODS_PER_YEAR[self.repayment_frequency]

    @property
    def installments(self) -> int:
        """Number of instalments in the repayment tenure (moratorium excluded)."""
        if self.repayment_frequency in MONTH_STEP:
            return max(1, math.ceil(self.tenure_months / MONTH_STEP[self.repayment_frequency]))
        return max(1, math.ceil(self.tenure_months * self.periods_per_year / 12))

    @property
    def effective_accrual_basis(self) -> str:
        return "daily" if self.interest_method == "simple" else self.accrual_basis

    @property
    def moratorium_end(self) -> date | None:
        if self.moratorium_months <= 0:
            return None
        return add_months(self.first_disbursement_date, self.moratorium_months)

    @property
    def capitalization_schedule(self) -> str | None:
        """Frequency at which unpaid interest is capitalised automatically, if ever."""
        if self.interest_method == "compound":
            freq = self.compounding_frequency or self.repayment_frequency
        elif self.interest_method == "reducing_balance" and self.capitalize_unpaid_interest:
            freq = self.capitalization_frequency or self.repayment_frequency
        else:
            return None
        return freq if freq in CAPITALIZATION_FREQUENCIES else "monthly"

    def with_(self, **kw) -> LoanTerms:
        return replace(self, **kw)


@dataclass(frozen=True)
class DisbursementEvent:
    date: date
    amount: Decimal
    ref: str | None = None


@dataclass(frozen=True)
class ChargeEvent:
    date: date
    amount: Decimal
    capitalized: bool = False
    kind: str = "other"
    ref: str | None = None


@dataclass(frozen=True)
class PaymentEvent:
    date: date
    amount: Decimal
    txn_type: str = "emi"
    manual: bool = False
    principal: Decimal | None = None
    interest: Decimal | None = None
    fees: Decimal | None = None
    reported_principal_after: Decimal | None = None
    verified: bool = False
    seq: int = 0
    ref: str | None = None


@dataclass(frozen=True)
class CapitalizationEvent:
    date: date
    amount: Decimal | None = None  # None → capitalise all accrued interest
    seq: int = 0
    ref: str | None = None


@dataclass(frozen=True)
class RateChangeEvent:
    date: date
    rate: Decimal
    ref: str | None = None


@dataclass
class LoanState:
    """Running balances. ``accrued`` is unrounded; post via money()."""

    date: date
    principal: Decimal = ZERO
    accrued: Decimal = ZERO
    fees_due: Decimal = ZERO
    disbursed: Decimal = ZERO  # flat-interest base and lifetime total

    def copy(self) -> LoanState:
        return LoanState(self.date, self.principal, self.accrued, self.fees_due, self.disbursed)


@dataclass
class AccrualSegment:
    start: date
    end: date
    days: int
    base: Decimal
    rate: Decimal
    interest: Decimal


@dataclass
class LedgerRow:
    date: date
    kind: str  # opening|disbursement|charge|payment|capitalization|auto_capitalization|rate_change
    ref: str | None
    description: str
    amount: Decimal = ZERO
    principal_component: Decimal = ZERO
    interest_component: Decimal = ZERO
    fees_component: Decimal = ZERO
    excess: Decimal = ZERO
    interest_accrued: Decimal = ZERO  # accrued since previous row (2 dp, display only)
    principal_before: Decimal = ZERO
    principal_after: Decimal = ZERO
    unpaid_interest_after: Decimal = ZERO
    fees_due_after: Decimal = ZERO
    rate: Decimal = ZERO
    txn_type: str | None = None
    verified: bool = False
    interest_adjustment: Decimal = ZERO
    reconciliation_adjustment: Decimal = ZERO
    excluded: bool = False  # dated on/before an opening balance: shown, not applied
    warnings: list[str] = field(default_factory=list)


@dataclass
class LedgerTotals:
    disbursed: Decimal = ZERO
    principal_repaid: Decimal = ZERO
    interest_paid: Decimal = ZERO
    fees_paid: Decimal = ZERO
    total_paid: Decimal = ZERO
    interest_capitalized: Decimal = ZERO
    charges_levied: Decimal = ZERO
    excess: Decimal = ZERO


@dataclass
class LedgerResult:
    rows: list[LedgerRow]
    state: LoanState  # as of the replay's as_of date (interest accrued to then)
    totals: LedgerTotals
    accruals: list[AccrualSegment]
    started: bool  # False when there is nothing to replay yet

    @property
    def unpaid_interest(self) -> Decimal:
        from .money import money

        return money(self.state.accrued) if self.state.accrued > 0 else ZERO


@dataclass
class ProjectedRow:
    index: int  # instalment number (0 for non-instalment rows)
    date: date
    kind: str  # instalment|moratorium_interest|prepayment|disbursement|capitalization
    opening_principal: Decimal
    payment: Decimal
    interest: Decimal
    principal: Decimal
    fees: Decimal
    closing_principal: Decimal
    unpaid_interest: Decimal
    cumulative_interest: Decimal
    cumulative_principal: Decimal
    rate: Decimal


@dataclass
class ProjectionResult:
    rows: list[ProjectedRow]
    emi: Decimal | None  # instalment amount at the first projected instalment
    closure_date: date | None
    total_interest: Decimal
    total_principal: Decimal
    total_fees: Decimal
    total_payment: Decimal
    remaining_principal: Decimal  # > 0 only when not repaid within the horizon
    warnings: list[str]

    @property
    def instalment_count(self) -> int:
        return sum(1 for r in self.rows if r.kind == "instalment" and r.payment > 0)
