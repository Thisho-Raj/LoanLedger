"""Closed-form loan formulas (all Decimal)."""

from __future__ import annotations

import math
from decimal import Decimal

from .money import HUNDRED, ONE, ZERO, D, money


class FormulaError(ValueError):
    pass


def periodic_rate(annual_rate: Decimal, periods_per_year: int = 12) -> Decimal:
    """r = R / (f × 100); for monthly loans r = R / 1200."""
    return D(annual_rate) / (HUNDRED * periods_per_year)


def emi(principal: Decimal, annual_rate: Decimal, n: int, periods_per_year: int = 12) -> Decimal:
    """EMI = P·r·(1+r)^n / ((1+r)^n − 1), or P/n at zero interest."""
    P = D(principal)
    if n <= 0:
        raise FormulaError("number of instalments must be positive")
    if P <= ZERO:
        return ZERO
    r = periodic_rate(annual_rate, periods_per_year)
    if r == ZERO:
        return money(P / n)
    g = (ONE + r) ** n
    return money(P * r * g / (g - ONE))


def emi_exact(principal: Decimal, annual_rate: Decimal, n: int, periods_per_year: int = 12) -> Decimal:
    """Unrounded EMI, for solvers."""
    P = D(principal)
    r = periodic_rate(annual_rate, periods_per_year)
    if r == ZERO:
        return P / n
    g = (ONE + r) ** n
    return P * r * g / (g - ONE)


def tenure_exact(principal: Decimal, annual_rate: Decimal, payment: Decimal, periods_per_year: int = 12) -> Decimal:
    """n = −ln(1 − rP/A) / ln(1 + r). Raises if the payment never repays the loan."""
    P, A = D(principal), D(payment)
    if A <= ZERO:
        raise FormulaError("payment must be positive")
    if P <= ZERO:
        return ZERO
    r = periodic_rate(annual_rate, periods_per_year)
    if r == ZERO:
        return P / A
    if A <= r * P:
        raise FormulaError(
            f"payment {money(A)} does not exceed the first period's interest {money(r * P)}; the loan would never be repaid"
        )
    return -(ONE - r * P / A).ln() / (ONE + r).ln()


def tenure(principal: Decimal, annual_rate: Decimal, payment: Decimal, periods_per_year: int = 12) -> int:
    n = tenure_exact(principal, annual_rate, payment, periods_per_year)
    # Tolerate floating residue from a payment rounded to paise (e.g. 12.0000003 → 12).
    return max(1, math.ceil(n - Decimal("0.0001")))


def principal_for_payment(payment: Decimal, annual_rate: Decimal, n: int, periods_per_year: int = 12) -> Decimal:
    """P = A·((1+r)^n − 1) / (r·(1+r)^n)."""
    A = D(payment)
    if n <= 0:
        raise FormulaError("number of instalments must be positive")
    r = periodic_rate(annual_rate, periods_per_year)
    if r == ZERO:
        return money(A * n)
    g = (ONE + r) ** n
    return money(A * (g - ONE) / (r * g))


def flat_total_interest(principal: Decimal, annual_rate: Decimal, tenure_months: int) -> Decimal:
    return money(D(principal) * D(annual_rate) * tenure_months / (HUNDRED * 12))


def flat_emi(principal: Decimal, annual_rate: Decimal, tenure_months: int, n: int) -> Decimal:
    return money((D(principal) + flat_total_interest(principal, annual_rate, tenure_months)) / n)


def simple_interest(principal: Decimal, annual_rate: Decimal, years: Decimal) -> Decimal:
    """SI = P × R × T / 100."""
    return money(D(principal) * D(annual_rate) * D(years) / HUNDRED)


def compound_amount(principal: Decimal, annual_rate: Decimal, years: Decimal, per_year: int) -> Decimal:
    """A = P(1 + R/(100m))^(mT). Non-integer mT uses exp/ln."""
    P = D(principal)
    base = ONE + D(annual_rate) / (HUNDRED * per_year)
    exponent = D(years) * per_year
    if exponent == exponent.to_integral_value():
        return money(P * base ** int(exponent))
    return money(P * (exponent * base.ln()).exp())


def compound_interest(principal: Decimal, annual_rate: Decimal, years: Decimal, per_year: int) -> Decimal:
    return compound_amount(principal, annual_rate, years, per_year) - money(principal)


def effective_annual_rate(annual_rate: Decimal, per_year: int) -> Decimal:
    """EAR in percent = ((1 + R/(100m))^m − 1) × 100. per_year=0 means continuous."""
    R = D(annual_rate) / HUNDRED
    if per_year == 0:
        ear = R.exp() - ONE
    else:
        ear = (ONE + R / per_year) ** per_year - ONE
    return (ear * HUNDRED).quantize(Decimal("0.0001"))
