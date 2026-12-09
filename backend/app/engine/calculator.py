"""Standalone calculator: no loan record needed."""

from __future__ import annotations

from datetime import date
from decimal import Decimal

from . import formulas
from .dates import MONTH_STEP, step
from .money import ZERO, D, money
from .projection import project
from .types import DisbursementEvent, LoanState, LoanTerms, ProjectionResult

COMPOUNDING = {"daily": 365, "monthly": 12, "quarterly": 4, "half_yearly": 2, "yearly": 1, "continuous": 0}


def _terms(annual_rate: Decimal, n: int, frequency: str, start: date, method: str, interest_method: str,
           payment: Decimal | None) -> LoanTerms:
    if frequency not in MONTH_STEP:
        raise formulas.FormulaError("calculator supports monthly, quarterly, half-yearly and yearly instalments")
    return LoanTerms(
        initial_rate=D(annual_rate),
        tenure_months=n * MONTH_STEP[frequency],
        repayment_start_date=step(start, frequency, 1),
        first_disbursement_date=start,
        interest_method=interest_method,
        accrual_basis="monthly",
        repayment_method=method,
        repayment_frequency=frequency,
        emi_amount=payment,
    )


def schedule(
    principal: Decimal,
    annual_rate: Decimal,
    n: int,
    frequency: str = "monthly",
    start: date | None = None,
    method: str = "fixed_emi",
    interest_method: str = "reducing_balance",
    payment: Decimal | None = None,
) -> ProjectionResult:
    """Full amortisation table for a fresh loan disbursed on ``start``."""
    start = start or date.today()
    if method == "custom" and not payment:
        raise formulas.FormulaError("custom repayment needs a payment amount")
    terms = _terms(annual_rate, n, frequency, start, method, interest_method,
                   money(payment) if payment else None)
    state = LoanState(start, principal=money(principal), disbursed=money(principal))
    return project(terms, state)


def emi_summary(principal: Decimal, annual_rate: Decimal, n: int, frequency: str = "monthly",
                interest_method: str = "reducing_balance") -> dict:
    ppy = 12 // MONTH_STEP[frequency]
    if interest_method == "flat":
        months = n * MONTH_STEP[frequency]
        amount = formulas.flat_emi(principal, annual_rate, months, n)
    else:
        amount = formulas.emi(principal, annual_rate, n, ppy)
    res = schedule(principal, annual_rate, n, frequency, interest_method=interest_method)
    return {
        "emi": amount,
        "instalments": res.instalment_count,
        "total_interest": res.total_interest,
        "total_payment": res.total_payment,
        "schedule": res,
    }


def tenure_summary(principal: Decimal, annual_rate: Decimal, payment: Decimal, frequency: str = "monthly") -> dict:
    ppy = 12 // MONTH_STEP[frequency]
    n = formulas.tenure(principal, annual_rate, payment, ppy)
    res = schedule(principal, annual_rate, n, frequency, method="custom", payment=payment)
    last = next((r for r in reversed(res.rows) if r.kind == "instalment"), None)
    return {
        "instalments": res.instalment_count,
        "months": res.instalment_count * MONTH_STEP[frequency],
        "exact_periods": formulas.tenure_exact(principal, annual_rate, payment, ppy),
        "final_payment": last.payment if last else ZERO,
        "total_interest": res.total_interest,
        "total_payment": res.total_payment,
        "schedule": res,
    }


def affordability_summary(payment: Decimal, annual_rate: Decimal, n: int, frequency: str = "monthly") -> dict:
    ppy = 12 // MONTH_STEP[frequency]
    principal = formulas.principal_for_payment(payment, annual_rate, n, ppy)
    res = schedule(principal, annual_rate, n, frequency)
    return {
        "principal": principal,
        "total_interest": res.total_interest,
        "total_payment": res.total_payment,
        "schedule": res,
    }


def interest_summary(principal: Decimal, annual_rate: Decimal, years: Decimal, compounding: str = "yearly") -> dict:
    m = COMPOUNDING[compounding]
    si = formulas.simple_interest(principal, annual_rate, years)
    if m == 0:
        amount = money(D(principal) * (D(annual_rate) / 100 * D(years)).exp())
    else:
        amount = formulas.compound_amount(principal, annual_rate, years, m)
    yearly = []
    whole_years = int(D(years))
    for y in range(1, whole_years + 1):
        if m == 0:
            a = money(D(principal) * (D(annual_rate) / 100 * y).exp())
        else:
            a = formulas.compound_amount(principal, annual_rate, Decimal(y), m)
        yearly.append({
            "year": y,
            "simple_total": money(D(principal) + formulas.simple_interest(principal, annual_rate, Decimal(y))),
            "compound_total": a,
        })
    return {
        "simple_interest": si,
        "simple_total": money(D(principal) + si),
        "compound_interest": amount - money(principal),
        "compound_total": amount,
        "effective_annual_rate": formulas.effective_annual_rate(annual_rate, m),
        "yearly": yearly,
    }


def effective_rate_summary(annual_rate: Decimal) -> dict:
    return {k: formulas.effective_annual_rate(annual_rate, m) for k, m in COMPOUNDING.items()}


__all__ = [
    "schedule", "emi_summary", "tenure_summary", "affordability_summary", "interest_summary",
    "effective_rate_summary", "DisbursementEvent",
]
