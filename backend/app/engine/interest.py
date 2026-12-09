"""Interest accrual between two dates on a fixed base, honouring rate changes,
day-count conventions and periodic (per-repayment-period) accrual."""

from __future__ import annotations

from bisect import bisect_right
from collections.abc import Iterable
from datetime import date
from decimal import Decimal

from .dates import PERIODS_PER_YEAR, boundaries_between, period_containing, year_length
from .money import HUNDRED, ZERO, D
from .types import AccrualSegment, LoanState, LoanTerms


class RateSchedule:
    def __init__(self, initial: Decimal, changes: Iterable[tuple[date, Decimal]] = ()):
        self.initial = D(initial)
        pts = sorted(((d, D(r)) for d, r in changes), key=lambda p: p[0])
        self.dates = [p[0] for p in pts]
        self.rates = [p[1] for p in pts]

    def rate_on(self, d: date) -> Decimal:
        i = bisect_right(self.dates, d)
        return self.rates[i - 1] if i else self.initial

    def breakpoints(self, start: date, end: date) -> list[date]:
        return [d for d in self.dates if start < d < end]

    @classmethod
    def for_terms(cls, terms: LoanTerms, overrides: Iterable[tuple[date, Decimal]] = ()) -> RateSchedule:
        """Loan's rate history; scenario overrides replace known changes on/after them."""
        overrides = sorted(overrides)
        changes = list(terms.rate_changes)
        if overrides:
            first = overrides[0][0]
            changes = [c for c in changes if c[0] < first] + list(overrides)
        return cls(terms.initial_rate, changes)


def interest_base(terms: LoanTerms, state: LoanState) -> Decimal:
    if state.principal <= ZERO:
        return ZERO
    if terms.interest_method == "flat":
        return state.disbursed
    return state.principal


def accrue(
    base: Decimal,
    start: date,
    end: date,
    terms: LoanTerms,
    rates: RateSchedule,
    segments: list[AccrualSegment] | None = None,
) -> Decimal:
    """Unrounded interest on ``base`` for [start, end)."""
    if end <= start or base <= ZERO:
        return ZERO
    cuts = {start, end, *rates.breakpoints(start, end)}
    basis = terms.effective_accrual_basis
    if basis == "daily" and terms.day_count == "act_act":
        cuts.update(date(y, 1, 1) for y in range(start.year + 1, end.year + 1))
    if basis == "monthly":
        cuts.update(boundaries_between(terms.repayment_start_date, terms.repayment_frequency, start, end))
    points = sorted(c for c in cuts if start <= c <= end)

    ppy = PERIODS_PER_YEAR[terms.repayment_frequency]
    total = ZERO
    for a, b in zip(points, points[1:]):
        days = (b - a).days
        rate = rates.rate_on(a)
        if basis == "daily":
            if terms.day_count == "act_360":
                denom = 360
            elif terms.day_count == "act_act":
                denom = year_length(a.year)
            else:
                denom = 365
            amount = base * rate * days / (HUNDRED * denom)
        else:
            ps, pe = period_containing(terms.repayment_start_date, terms.repayment_frequency, a)
            amount = base * rate * days / (HUNDRED * ppy * (pe - ps).days)
        total += amount
        if segments is not None:
            segments.append(AccrualSegment(a, b, days, base, rate, amount))
    return total
