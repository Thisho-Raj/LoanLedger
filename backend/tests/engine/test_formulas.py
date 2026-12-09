"""Closed-form formulas checked against published values and an independent float implementation."""

from decimal import Decimal as D

import pytest

from app.engine import formulas


def float_emi(p, annual, n):
    r = annual / 1200
    if r == 0:
        return p / n
    return p * r * (1 + r) ** n / ((1 + r) ** n - 1)


@pytest.mark.parametrize(
    "p,rate,n,expected",
    [
        # Widely published reference values (bank EMI tables).
        ("1000000", "10", 240, "9650.22"),
        ("100000", "12", 12, "8884.88"),
        ("500000", "8.5", 60, None),
        ("2500000", "8.75", 360, None),
        ("750000", "11.25", 84, None),
        ("300000", "7", 36, None),
    ],
)
def test_emi_matches_reference(p, rate, n, expected):
    got = formulas.emi(D(p), D(rate), n)
    ref = expected or f"{float_emi(float(p), float(rate), n):.2f}"
    assert got == D(ref)


def test_emi_zero_interest_is_principal_over_n():
    assert formulas.emi(D("120000"), D("0"), 12) == D("10000.00")
    assert formulas.emi(D("100"), D("0"), 3) == D("33.33")


def test_emi_rejects_non_positive_n():
    with pytest.raises(formulas.FormulaError):
        formulas.emi(D("1000"), D("10"), 0)


def test_quarterly_emi_uses_quarterly_rate():
    # r = 12 / (4 × 100) = 0.03
    got = formulas.emi(D("100000"), D("12"), 8, periods_per_year=4)
    r = 0.03
    ref = 100000 * r * (1 + r) ** 8 / ((1 + r) ** 8 - 1)
    assert got == D(f"{ref:.2f}")


def test_tenure_inverts_emi():
    assert formulas.tenure(D("100000"), D("12"), D("8884.88")) == 12
    assert formulas.tenure(D("1000000"), D("10"), D("9650.22")) == 240
    # Paying more shortens it.
    assert formulas.tenure(D("1000000"), D("10"), D("15000")) < 240


def test_tenure_zero_interest():
    assert formulas.tenure(D("1000"), D("0"), D("300")) == 4


def test_tenure_impossible_payment():
    with pytest.raises(formulas.FormulaError):
        # Interest for the first month is 1000; paying 1000 never reduces principal.
        formulas.tenure(D("100000"), D("12"), D("1000"))


def test_principal_for_payment_inverts_emi():
    assert abs(formulas.principal_for_payment(D("8884.88"), D("12"), 12) - D("100000")) <= D("0.05")
    assert formulas.principal_for_payment(D("1000"), D("0"), 12) == D("12000.00")


def test_simple_and_compound_interest():
    assert formulas.simple_interest(D("10000"), D("5"), D("3")) == D("1500.00")
    # 10000 × 1.05^3 = 11576.25
    assert formulas.compound_interest(D("10000"), D("5"), D("3"), 1) == D("1576.25")
    # Quarterly: 10000 × (1.0125)^12 = 11607.55
    assert formulas.compound_amount(D("10000"), D("5"), D("3"), 4) == D("11607.55")


def test_effective_annual_rate():
    assert formulas.effective_annual_rate(D("12"), 12) == D("12.6825")
    assert formulas.effective_annual_rate(D("12"), 1) == D("12.0000")
    assert formulas.effective_annual_rate(D("10"), 4) == D("10.3813")


def test_flat_emi():
    # 1,00,000 at 10% flat for 12 months: interest 10,000 → EMI 9,166.67
    assert formulas.flat_total_interest(D("100000"), D("10"), 12) == D("10000.00")
    assert formulas.flat_emi(D("100000"), D("10"), 12, 12) == D("9166.67")
