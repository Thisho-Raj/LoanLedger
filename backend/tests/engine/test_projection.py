"""Projection, simulator, calculator and instalment-status behaviour."""

from datetime import date
from decimal import Decimal as D

from app.engine import calculator
from app.engine.dates import step
from app.engine.ledger import replay
from app.engine.money import money
from app.engine.projection import ProjectionOptions, original_plan, project, scheduled_emi
from app.engine.simulator import Scenario, simulate
from app.engine.status import instalment_status
from app.engine.types import DisbursementEvent, LoanState, LoanTerms, PaymentEvent

START = date(2025, 1, 1)


def terms(**kw):
    base = dict(
        initial_rate=D("12"),
        tenure_months=12,
        repayment_start_date=date(2025, 2, 1),
        first_disbursement_date=START,
        accrual_basis="monthly",
    )
    base.update(kw)
    return LoanTerms(**base)


def float_schedule(p, annual, n):
    """Independent float amortisation with per-period rounding, for cross-checking."""
    r = annual / 1200
    emi = round(p * r * (1 + r) ** n / ((1 + r) ** n - 1) + 1e-9, 2)
    bal, tot_int = p, 0.0
    for k in range(n):
        i = round(bal * r + 1e-9, 2)
        pay = emi if k < n - 1 else bal + i
        bal = round(bal - (pay - i), 2)
        tot_int += i
    return emi, round(tot_int, 2), bal


def test_plan_matches_independent_float_amortisation():
    for p, rate, n in [(100000, 12, 12), (1000000, 10, 240), (500000, 8.5, 60), (250000, 15, 36)]:
        plan = calculator.schedule(D(str(p)), D(str(rate)), n, start=START)
        emi, tot_int, _ = float_schedule(p, rate, n)
        assert plan.emi == D(f"{emi:.2f}")
        assert abs(plan.total_interest - D(f"{tot_int:.2f}")) <= D("0.05")
        assert plan.instalment_count == n
        assert plan.rows[-1].closing_principal == 0
        assert plan.total_principal == D(str(p))


def test_final_instalment_adjusted():
    plan = calculator.schedule(D("100000"), D("12"), 12, start=START)
    last = plan.rows[-1]
    assert last.payment != plan.emi
    assert last.payment == last.principal + last.interest
    assert abs(last.payment - plan.emi) < D("1")


def test_zero_interest_schedule():
    plan = calculator.schedule(D("100000"), D("0"), 3, start=START)
    assert [r.payment for r in plan.rows] == [D("33333.33"), D("33333.33"), D("33333.34")]
    assert plan.total_interest == 0


def test_equal_principal():
    plan = calculator.schedule(D("120000"), D("12"), 12, start=START, method="equal_principal")
    assert all(r.principal == D("10000.00") for r in plan.rows)
    assert plan.rows[0].interest == D("1200.00")
    assert plan.rows[-1].interest == D("100.00")
    assert plan.total_interest == D("7800.00")


def test_flat_rate_schedule():
    plan = calculator.schedule(D("100000"), D("10"), 12, start=START, interest_method="flat")
    assert plan.emi == D("9166.67")
    assert abs(plan.total_interest - D("10000")) <= D("0.10")
    assert plan.instalment_count == 12


def test_moratorium_capitalised_then_amortised():
    t = terms(
        first_disbursement_date=date(2024, 1, 1), repayment_start_date=date(2025, 2, 1),
        moratorium_months=12, moratorium_interest="capitalize", accrual_basis="daily", tenure_months=24,
        initial_rate=D("10"),
    )
    plan = original_plan(t, [DisbursementEvent(date(2024, 1, 1), D("100000"))])
    caps = [r for r in plan.rows if r.kind == "capitalization"]
    assert len(caps) == 1 and caps[0].payment == 0
    assert caps[0].closing_principal == D("110027.40")
    inst = [r for r in plan.rows if r.kind == "instalment"]
    assert len(inst) == 24
    assert inst[-1].closing_principal == 0


def test_moratorium_interest_paid_schedule():
    t = terms(
        first_disbursement_date=date(2025, 1, 1), repayment_start_date=date(2025, 7, 1),
        moratorium_months=5, moratorium_interest="pay", initial_rate=D("12"),
    )
    plan = original_plan(t, [DisbursementEvent(date(2025, 1, 1), D("100000"))])
    mor = [r for r in plan.rows if r.kind == "moratorium_interest"]
    assert len(mor) == 5
    assert all(r.payment == D("1000.00") for r in mor)


def test_negative_amortisation_warning():
    t = terms(emi_amount=D("500"))
    st = LoanState(START, principal=D("100000"), disbursed=D("100000"))
    res = project(t, st, opts=ProjectionOptions(max_periods=24))
    assert "instalment_below_interest" in res.warnings
    assert "not_repaid_within_horizon" in res.warnings


def test_reduce_emi_vs_reduce_tenure_after_prepayment():
    disb = [DisbursementEvent(START, D("1000000"))]
    t = terms(tenure_months=120, initial_rate=D("9"))
    plan = original_plan(t, disb)
    pays = [PaymentEvent(r.date, r.payment, seq=i) for i, r in enumerate(plan.rows[:12])]
    pays.append(PaymentEvent(date(2026, 1, 15), D("200000"), txn_type="additional_principal", seq=99))
    as_of = date(2026, 1, 20)

    led = replay(t, disb, pays, as_of=as_of)
    base_emi = scheduled_emi(t, disb).amount
    tenure_case = project(t, led.state, opts=ProjectionOptions(base_emi=base_emi))
    emi_case = project(t.with_(prepayment_policy="reduce_emi"), led.state, opts=ProjectionOptions(base_emi=base_emi))

    assert tenure_case.emi == plan.emi
    assert tenure_case.closure_date < plan.closure_date
    assert emi_case.emi < plan.emi
    assert emi_case.closure_date == plan.closure_date


def test_future_disbursement_in_projection():
    disb = [DisbursementEvent(START, D("50000")), DisbursementEvent(date(2025, 6, 1), D("50000"))]
    t = terms(repayment_start_date=date(2025, 8, 1), tenure_months=12)
    plan = original_plan(t, disb)
    assert any(r.kind == "disbursement" for r in plan.rows)
    assert plan.total_principal == D("100000.00")


def test_rate_change_policy():
    disb = [DisbursementEvent(START, D("500000"))]
    t = terms(tenure_months=60, initial_rate=D("9"), rate_changes=((date(2026, 1, 10), D("10.5")),))
    st = replay(t, disb, as_of=date(2025, 12, 31)).state
    base = scheduled_emi(t, disb).amount
    keep = project(t, st, opts=ProjectionOptions(base_emi=base))
    adjust = project(t.with_(rate_change_policy="adjust_emi"), st, opts=ProjectionOptions(base_emi=base))
    assert keep.emi == base  # same EMI, longer tenure
    assert adjust.rows[-1].date < keep.rows[-1].date or adjust.emi != base


def test_simulator_lump_sum_saves_interest():
    disb = [DisbursementEvent(START, D("1000000"))]
    t = terms(tenure_months=240, initial_rate=D("10"))
    st = replay(t, disb, as_of=START).state
    base = scheduled_emi(t, disb).amount
    cmp_ = simulate(t, st, [], Scenario(lump_sums=[(date(2026, 1, 1), D("100000"))]), ProjectionOptions(base_emi=base))
    assert cmp_.interest_saved > 0
    assert cmp_.months_saved and cmp_.months_saved > 0
    assert cmp_.revised_emi == cmp_.baseline_emi


def test_simulator_target_closure_date_closes_on_date():
    disb = [DisbursementEvent(START, D("1000000"))]
    t = terms(tenure_months=240, initial_rate=D("10"))
    st = replay(t, disb, as_of=START).state
    target = step(t.repayment_start_date, "monthly", 119)
    cmp_ = simulate(t, st, [], Scenario(target_closure_date=target), ProjectionOptions(base_emi=D("9650.22")))
    assert cmp_.revised_closure == target
    assert cmp_.revised_emi > D("9650.22")
    # Independent check: 10 years at 10% on 10L ≈ 13,215.07
    assert abs(cmp_.revised_emi - D("13215.07")) <= D("0.05")


def test_simulator_lower_emi_extends():
    disb = [DisbursementEvent(START, D("1000000"))]
    t = terms(tenure_months=240, initial_rate=D("10"))
    st = replay(t, disb, as_of=START).state
    cmp_ = simulate(t, st, [], Scenario(new_emi=D("9000")), ProjectionOptions(base_emi=D("9650.22")))
    assert cmp_.months_saved < 0
    assert cmp_.interest_saved < 0


def test_simulator_recurring_extra():
    disb = [DisbursementEvent(START, D("500000"))]
    t = terms(tenure_months=120, initial_rate=D("9"))
    st = replay(t, disb, as_of=START).state
    cmp_ = simulate(t, st, [], Scenario(recurring_amount=D("2000")), ProjectionOptions())
    assert cmp_.interest_saved > 0
    assert any(r.kind == "prepayment" for r in cmp_.scenario.rows)


def test_instalment_status():
    sched = [(date(2025, 2, 1), D("1000")), (date(2025, 3, 1), D("1000")), (date(2025, 4, 1), D("1000")),
             (date(2025, 5, 1), D("1000")), (date(2025, 6, 1), D("1000"))]
    pays = [(date(2025, 2, 1), D("1000")), (date(2025, 3, 10), D("1000")), (date(2025, 4, 1), D("400"))]
    st = instalment_status(sched, pays, today=date(2025, 5, 15), grace_days=3)
    assert [s.status for s in st] == ["paid", "paid_late", "partial", "overdue", "upcoming"]
    assert st[2].paid == D("400")


def test_calculator_summaries():
    t = calculator.tenure_summary(D("100000"), D("12"), D("10000"))
    assert t["instalments"] == 11
    assert t["final_payment"] < D("10000")
    a = calculator.affordability_summary(D("9650.22"), D("10"), 240)
    # 9650.22 is rounded up from 9650.2163; 0.0037 × annuity factor 103.62 ≈ 0.38
    assert abs(a["principal"] - D("1000000.38")) <= D("0.01")
    s = calculator.interest_summary(D("10000"), D("5"), D("3"), "yearly")
    assert s["compound_interest"] == D("1576.25")
    assert len(s["yearly"]) == 3
    assert money(D("1")) == D("1.00")
