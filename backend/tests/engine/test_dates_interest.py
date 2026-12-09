from datetime import date
from decimal import Decimal as D
from fractions import Fraction

from app.engine.dates import add_months, boundaries_between, months_between, period_index, step
from app.engine.interest import RateSchedule, accrue
from app.engine.money import money
from app.engine.types import LoanTerms


def terms(**kw):
    base = dict(
        initial_rate=D("10"),
        tenure_months=12,
        repayment_start_date=date(2025, 2, 1),
        first_disbursement_date=date(2025, 1, 1),
        accrual_basis="daily",
    )
    base.update(kw)
    return LoanTerms(**base)


def test_month_end_anchor_does_not_drift():
    a = date(2024, 1, 31)
    assert [step(a, "monthly", k) for k in range(4)] == [
        date(2024, 1, 31), date(2024, 2, 29), date(2024, 3, 31), date(2024, 4, 30)
    ]
    assert add_months(date(2023, 1, 31), 1) == date(2023, 2, 28)


def test_period_index_and_boundaries():
    a = date(2025, 1, 5)
    assert period_index(a, "monthly", date(2025, 3, 4)) == 1
    assert period_index(a, "monthly", date(2025, 3, 5)) == 2
    assert period_index(a, "monthly", date(2024, 12, 31)) == -1
    assert boundaries_between(a, "quarterly", date(2025, 1, 5), date(2025, 12, 31)) == [
        date(2025, 4, 5), date(2025, 7, 5), date(2025, 10, 5)
    ]
    assert step(a, "weekly", 2) == date(2025, 1, 19)


def test_months_between():
    assert months_between(date(2025, 1, 15), date(2026, 1, 15)) == 12
    assert months_between(date(2025, 1, 31), date(2025, 2, 28)) == 1
    assert months_between(date(2025, 1, 15), date(2025, 2, 14)) == 0


def test_daily_act_365():
    t = terms()
    got = accrue(D("100000"), date(2025, 1, 1), date(2025, 2, 1), t, RateSchedule(D("10")))
    assert money(got) == D("849.32")  # 100000 × 10% × 31/365


def test_daily_act_act_splits_leap_year():
    t = terms(day_count="act_act")
    got = accrue(D("100000"), date(2023, 12, 15), date(2024, 1, 15), t, RateSchedule(D("10")))
    ref = Fraction(100000) * Fraction(1, 10) * (Fraction(17, 365) + Fraction(14, 366))
    assert money(got) == money(D(ref.numerator) / D(ref.denominator))


def test_daily_act_360():
    t = terms(day_count="act_360")
    got = accrue(D("36000"), date(2025, 1, 1), date(2025, 1, 11), t, RateSchedule(D("10")))
    assert money(got) == D("100.00")


def test_monthly_accrual_full_period_is_P_times_r():
    t = terms(accrual_basis="monthly")
    got = accrue(D("120000"), date(2025, 2, 1), date(2025, 3, 1), t, RateSchedule(D("12")))
    assert money(got) == D("1200.00")  # identical for a 28-day February


def test_monthly_accrual_prorates_partial_period():
    t = terms(accrual_basis="monthly")
    # 2025-03-01 → 2025-03-16 is 15 of March's 31 days.
    got = accrue(D("120000"), date(2025, 3, 1), date(2025, 3, 16), t, RateSchedule(D("12")))
    assert money(got) == money(D("1200") * 15 / 31)


def test_rate_change_splits_segment():
    t = terms()
    rs = RateSchedule(D("10"), [(date(2025, 1, 11), D("12"))])
    got = accrue(D("36500"), date(2025, 1, 1), date(2025, 1, 21), t, rs)
    # 10 days at 10% + 10 days at 12% on 36,500 → 100 + 120
    assert money(got) == D("220.00")


def test_rate_overrides_replace_later_known_changes():
    t = terms(rate_changes=((date(2025, 6, 1), D("11")), (date(2026, 1, 1), D("12"))))
    rs = RateSchedule.for_terms(t, [(date(2025, 9, 1), D("9"))])
    assert rs.rate_on(date(2025, 7, 1)) == D("11")
    assert rs.rate_on(date(2026, 6, 1)) == D("9")


def test_zero_base_or_empty_period():
    t = terms()
    assert accrue(D("0"), date(2025, 1, 1), date(2025, 2, 1), t, RateSchedule(D("10"))) == 0
    assert accrue(D("100"), date(2025, 1, 1), date(2025, 1, 1), t, RateSchedule(D("10"))) == 0
