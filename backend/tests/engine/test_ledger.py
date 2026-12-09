"""Ledger replay against hand-computed examples."""

from datetime import date
from decimal import Decimal as D

from app.engine.ledger import allocate, replay
from app.engine.money import money
from app.engine.projection import original_plan
from app.engine.types import (
    CapitalizationEvent,
    ChargeEvent,
    DisbursementEvent,
    LoanTerms,
    PaymentEvent,
)

JAN1 = date(2025, 1, 1)


def terms(**kw):
    base = dict(
        initial_rate=D("10"),
        tenure_months=12,
        repayment_start_date=date(2025, 2, 1),
        first_disbursement_date=JAN1,
        accrual_basis="daily",
    )
    base.update(kw)
    return LoanTerms(**base)


DISB = [DisbursementEvent(JAN1, D("100000"))]


def test_auto_allocation_daily_interest():
    res = replay(terms(), DISB, [PaymentEvent(date(2025, 2, 1), D("1000"))])
    row = res.rows[-1]
    assert row.interest_component == D("849.32")  # 100000 × 10% × 31/365
    assert row.principal_component == D("150.68")  # payment − interest − fees
    assert row.principal_before == D("100000.00")
    assert row.principal_after == D("99849.32")
    assert res.totals.principal_repaid + res.totals.interest_paid == D("1000.00")


def test_insufficient_payment_leaves_unpaid_interest_uncapitalised():
    res = replay(terms(), DISB, [PaymentEvent(date(2025, 2, 1), D("500"))])
    row = res.rows[-1]
    assert row.interest_component == D("500.00")
    assert row.principal_component == D("0")
    assert row.unpaid_interest_after == D("349.32")
    assert row.principal_after == D("100000.00")  # not capitalised
    assert "insufficient_for_interest" in row.warnings


def test_unpaid_interest_collected_first_next_time():
    pays = [PaymentEvent(date(2025, 2, 1), D("500"), seq=1), PaymentEvent(date(2025, 3, 1), D("2000"), seq=2)]
    res = replay(terms(), DISB, pays)
    second = res.rows[-1]
    feb_interest = money(D("100000") * D("0.10") * 28 / 365)  # 767.12
    assert second.interest_component == D("349.32") + feb_interest


def test_explicit_capitalisation_flag_capitalises_at_boundary():
    t = terms(capitalize_unpaid_interest=True, capitalization_frequency="monthly")
    res = replay(t, DISB, [PaymentEvent(date(2025, 2, 1), D("500"))], as_of=date(2025, 2, 2))
    kinds = [r.kind for r in res.rows]
    assert "auto_capitalization" in kinds
    cap = next(r for r in res.rows if r.kind == "auto_capitalization")
    assert cap.amount == D("349.32")
    assert res.state.principal == D("100349.32")


def test_overpayment_closes_loan_and_records_excess():
    res = replay(terms(), DISB, [PaymentEvent(date(2025, 2, 1), D("101000"), txn_type="closure_payment")])
    row = res.rows[-1]
    assert row.principal_after == 0
    assert row.excess == D("101000") - D("849.32") - D("100000")
    assert "overpayment" in row.warnings
    assert res.totals.excess == row.excess


def test_type_specific_allocation():
    dues = {"principal": D("1000"), "interest": D("50"), "fees": D("20")}
    order = ("fees", "interest", "principal")
    assert allocate(D("100"), dues, order, "emi").__dict__ == {
        "principal": D("30"), "interest": D("50"), "fees": D("20"), "excess": D("0")}
    a = allocate(D("100"), dues, order, "principal_only")
    assert (a.principal, a.interest, a.fees) == (D("100"), 0, 0)
    a = allocate(D("100"), dues, order, "interest_only")
    assert (a.interest, a.excess) == (D("50"), D("50"))
    a = allocate(D("100"), dues, ("interest", "principal", "fees"), "emi")
    assert (a.interest, a.principal, a.fees) == (D("50"), D("50"), 0)


def test_charges_payable_and_capitalised():
    charges = [
        ChargeEvent(date(2025, 1, 10), D("500"), kind="penalty"),
        ChargeEvent(date(2025, 1, 10), D("200"), capitalized=True, kind="legal"),
    ]
    res = replay(terms(), DISB, [PaymentEvent(date(2025, 2, 1), D("2000"))], charges)
    pay = res.rows[-1]
    assert pay.fees_component == D("500.00")
    # Interest: 9 days on 100000 + 22 days on 100200
    exp_int = money(D("100000") * D("0.1") * 9 / 365 + D("100200") * D("0.1") * 22 / 365)
    assert pay.interest_component == exp_int
    assert pay.principal_component == D("1500") - exp_int
    assert res.totals.charges_levied == D("700.00")


def test_manual_bank_allocation_and_reconciliation():
    p = PaymentEvent(
        date(2025, 2, 1), D("1000"), manual=True, principal=D("140"), interest=D("860"), fees=D("0"),
        reported_principal_after=D("99860.50"), verified=True,
    )
    res = replay(terms(), DISB, [p])
    row = res.rows[-1]
    assert row.interest_component == D("860.00")
    assert row.interest_adjustment == D("10.68")  # bank charged 860 vs modelled 849.32
    assert row.unpaid_interest_after == 0
    assert row.reconciliation_adjustment == D("99860.50") - D("99860.00")
    assert row.principal_after == D("99860.50")
    assert row.verified


def test_multiple_disbursements():
    disb = [DisbursementEvent(JAN1, D("50000")), DisbursementEvent(date(2025, 1, 16), D("50000"))]
    res = replay(terms(), disb, [PaymentEvent(date(2025, 2, 1), D("1000"))])
    exp_int = money(D("50000") * D("0.1") * 15 / 365 + D("100000") * D("0.1") * 16 / 365)
    assert res.rows[-1].interest_component == exp_int
    assert res.totals.disbursed == D("100000.00")


def test_floating_rate_change():
    t = terms(rate_changes=((date(2025, 1, 16), D("12")),))
    res = replay(t, DISB, [PaymentEvent(date(2025, 2, 1), D("2000"))])
    exp_int = money(D("100000") * (D("0.10") * 15 + D("0.12") * 16) / 365)
    assert res.rows[-1].interest_component == exp_int
    assert any(r.kind == "rate_change" for r in res.rows)


def test_moratorium_interest_capitalised_at_end():
    t = terms(
        first_disbursement_date=date(2024, 1, 1), repayment_start_date=date(2025, 2, 1),
        moratorium_months=12, moratorium_interest="capitalize",
    )
    res = replay(t, [DisbursementEvent(date(2024, 1, 1), D("100000"))], as_of=date(2025, 1, 1))
    # 2024 is a leap year: 366 days at ACT/365
    expected = money(D("100000") * D("0.1") * 366 / 365)
    assert expected == D("10027.40")
    assert res.state.principal == D("100000") + expected
    assert res.totals.interest_capitalized == expected


def test_moratorium_accrue_keeps_interest_separate():
    t = terms(
        first_disbursement_date=date(2024, 1, 1), repayment_start_date=date(2025, 2, 1),
        moratorium_months=12, moratorium_interest="accrue",
    )
    res = replay(t, [DisbursementEvent(date(2024, 1, 1), D("100000"))], as_of=date(2025, 1, 1))
    assert res.state.principal == D("100000.00")
    assert res.unpaid_interest == D("10027.40")


def test_compound_monthly_without_payments():
    t = terms(interest_method="compound", compounding_frequency="monthly", accrual_basis="monthly")
    res = replay(t, DISB, as_of=date(2026, 1, 1))
    # 12 monthly capitalisations at 10%/12: 100000 × (1 + 1/120)^12 = 110471.31
    assert abs(res.state.principal - D("110471.31")) <= D("0.05")


def test_manual_capitalisation_event():
    res = replay(terms(), DISB, capitalizations=[CapitalizationEvent(date(2025, 2, 1), None)])
    assert res.state.principal == D("100849.32")
    assert res.totals.interest_capitalized == D("849.32")


def test_opening_balance_import_ignores_prior_events():
    t = terms(opening_date=date(2025, 6, 1), opening_principal=D("50000"), opening_interest=D("200"))
    pays = [PaymentEvent(date(2025, 3, 1), D("9999"), seq=1), PaymentEvent(date(2025, 7, 1), D("1000"), seq=2)]
    res = replay(t, DISB, pays)
    assert res.rows[0].kind == "opening"
    excluded = [r for r in res.rows if r.excluded]
    assert len(excluded) == 2  # the disbursement and the March payment
    last = res.rows[-1]
    exp_int = money(D("50000") * D("0.1") * 30 / 365) + D("200")
    assert last.interest_component == exp_int
    assert last.principal_after == D("50000") - (D("1000") - exp_int)


def test_zero_interest_loan():
    t = terms(initial_rate=D("0"))
    res = replay(t, DISB, [PaymentEvent(date(2025, 2, 1), D("10000"))])
    assert res.rows[-1].interest_component == 0
    assert res.state.principal == D("90000.00")


def test_replay_reproduces_textbook_schedule():
    """Paying the projected EMI on every due date must land exactly on the plan."""
    t = terms(accrual_basis="monthly", tenure_months=24, initial_rate=D("9.5"))
    plan = original_plan(t, DISB)
    pays = [PaymentEvent(r.date, r.payment, seq=i) for i, r in enumerate(plan.rows) if r.kind == "instalment"]
    res = replay(t, DISB, pays)
    assert res.state.principal == 0
    assert res.totals.interest_paid == plan.total_interest
    for row, prow in zip([r for r in res.rows if r.kind == "payment"], [r for r in plan.rows if r.kind == "instalment"]):
        assert row.interest_component == prow.interest
        assert row.principal_after == prow.closing_principal


def test_upfront_fees_counted():
    res = replay(terms(), DISB, upfront_fees=D("1180"))
    assert res.totals.fees_paid == D("1180.00")


def test_empty_loan():
    res = replay(terms(), [], [])
    assert not res.started
