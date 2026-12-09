"""Cross-loan aggregates for the dashboard, analytics and reports."""

from __future__ import annotations

import uuid
from bisect import bisect_right
from collections import defaultdict
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select
from sqlalchemy.orm import Session, selectinload

from ..engine.dates import add_months
from ..engine.money import ZERO, money
from ..models import Loan
from .loans import LoanAnalysis, analyze, today

SUM_KEYS = (
    "original_amount", "disbursed_total", "outstanding_principal", "accrued_interest", "fees_due",
    "principal_repaid", "interest_paid", "fees_paid", "total_paid", "remaining_interest_estimate",
    "overdue_amount",
)


def load_loans(db: Session, user_id: uuid.UUID, include_archived: bool = False,
               loan_ids: list[uuid.UUID] | None = None) -> list[Loan]:
    q = (select(Loan).where(Loan.user_id == user_id)
         .options(selectinload(Loan.disbursements), selectinload(Loan.rate_changes),
                  selectinload(Loan.charges), selectinload(Loan.transactions))
         .order_by(Loan.created_at))
    if not include_archived:
        q = q.where(Loan.archived_at.is_(None))
    if loan_ids:
        q = q.where(Loan.id.in_(loan_ids))
    return list(db.scalars(q).unique())


def analyze_all(db: Session, user_id: uuid.UUID, include_archived: bool = False,
                loan_ids: list[uuid.UUID] | None = None) -> list[LoanAnalysis]:
    return [analyze(l) for l in load_loans(db, user_id, include_archived, loan_ids)]


def loan_card(a: LoanAnalysis) -> dict:
    l = a.loan
    return {
        "id": l.id, "name": l.name, "category": l.category, "custom_category": l.custom_category,
        "lender_name": l.lender_name, "status": l.status, "archived": l.archived_at is not None,
        **{k: a.metrics[k] for k in (
            "original_amount", "outstanding_principal", "accrued_interest", "principal_repaid",
            "interest_paid", "progress_percent", "next_payment_date", "next_payment_amount",
            "estimated_closure_date", "scheduled_emi", "current_rate", "overdue_count", "overdue_amount",
            "remaining_interest_estimate", "warnings",
        )},
    }


def dashboard(analyses: list[LoanAnalysis], horizon_days: int = 45) -> dict:
    totals = {k: money(sum((a.metrics[k] for a in analyses), ZERO)) for k in SUM_KEYS}
    active = [a for a in analyses if a.loan.status == "active"]
    closed = [a for a in analyses if a.loan.status == "closed"]
    t = today()

    upcoming = []
    for a in analyses:
        for d in a.due:
            if d.status in ("overdue", "partial"):
                upcoming.append({"loan_id": a.loan.id, "loan_name": a.loan.name, "date": d.due_date,
                                 "amount": money(d.scheduled - d.paid), "status": "overdue"})
        if a.loan.status != "active":
            continue
        for r in a.projection.rows:
            if r.kind not in ("instalment", "moratorium_interest"):
                continue
            if r.date > t + timedelta(days=horizon_days):
                break
            upcoming.append({"loan_id": a.loan.id, "loan_name": a.loan.name, "date": r.date,
                             "amount": r.payment, "status": "upcoming"})
    upcoming.sort(key=lambda x: (x["status"] != "overdue", x["date"]))

    closures = [a.metrics["estimated_closure_date"] for a in active]
    debt_free = None if not active or any(c is None for c in closures) else max(closures)
    repaid, outstanding = totals["principal_repaid"], totals["outstanding_principal"]
    progress = (repaid / (repaid + outstanding) * 100) if repaid + outstanding > 0 else ZERO
    return {
        "totals": totals,
        "active_count": len(active),
        "closed_count": len(closed),
        "upcoming": upcoming[:20],
        "debt_free_date": debt_free,
        "debt_free_unknown": bool(active) and debt_free is None,
        "progress_percent": progress.quantize(Decimal("0.1")),
        "monthly_commitment": money(sum((a.metrics["scheduled_emi"] or ZERO for a in active), ZERO)),
        "loans": [loan_card(a) for a in analyses],
    }


def _month(d: date) -> str:
    return f"{d.year:04d}-{d.month:02d}"


def fiscal_year(d: date) -> str:
    """Indian financial year label, e.g. 2025-26 for April 2025 → March 2026."""
    start = d.year if d.month >= 4 else d.year - 1
    return f"FY {start}-{str(start + 1)[2:]}"


def series(analyses: list[LoanAnalysis], start: date | None = None, end: date | None = None) -> dict:
    t = today()

    def in_range(d: date) -> bool:
        return (start is None or d >= start) and (end is None or d <= end)

    monthly: dict[str, dict] = defaultdict(lambda: {"principal": ZERO, "interest": ZERO, "fees": ZERO, "total": ZERO, "count": 0})
    yearly: dict[str, dict] = defaultdict(lambda: {"principal": ZERO, "interest": ZERO, "fees": ZERO, "total": ZERO, "count": 0})
    fy: dict[str, dict] = defaultdict(lambda: {"principal": ZERO, "interest": ZERO, "fees": ZERO, "total": ZERO, "count": 0})
    actual_by_month: dict[str, Decimal] = defaultdict(lambda: ZERO)
    planned_by_month: dict[str, Decimal] = defaultdict(lambda: ZERO)
    distribution = {"principal": ZERO, "interest": ZERO, "fees": ZERO}

    for a in analyses:
        for r in a.ledger.rows:
            if r.kind != "payment" or r.excluded or not in_range(r.date):
                continue
            for bucket in (monthly[_month(r.date)], yearly[str(r.date.year)], fy[fiscal_year(r.date)]):
                bucket["principal"] += r.principal_component
                bucket["interest"] += r.interest_component
                bucket["fees"] += r.fees_component
                bucket["total"] += r.amount
                bucket["count"] += 1
            distribution["principal"] += r.principal_component
            distribution["interest"] += r.interest_component
            distribution["fees"] += r.fees_component
            actual_by_month[_month(r.date)] += r.amount
        for r in a.plan.rows:
            if r.kind in ("instalment", "moratorium_interest") and r.date <= t and in_range(r.date):
                planned_by_month[_month(r.date)] += r.payment

    # Outstanding balance over time: month-end step function per loan.
    points_per_loan = []
    first_date, last_date = None, t
    for a in analyses:
        pts: list[tuple[date, Decimal]] = []
        for r in a.ledger.rows:
            if r.excluded or r.kind == "rate_change":
                continue
            pts.append((r.date, r.principal_after))
        if a.loan.status == "active":
            for r in a.projection.rows:
                pts.append((r.date, r.closing_principal))
        if not pts:
            continue
        pts.sort(key=lambda p: p[0])
        points_per_loan.append((a.loan, [p[0] for p in pts], [p[1] for p in pts]))
        first_date = min(first_date or pts[0][0], pts[0][0])
        last_date = max(last_date, pts[-1][0])

    balance = []
    if first_date:
        lo = start or first_date
        hi = min(end or last_date, add_months(t, 12 * 40))
        m = date(lo.year, lo.month, 1)
        while m <= hi:
            month_end = add_months(m, 1) - timedelta(days=1)
            point = {"month": _month(m), "projected": month_end > t, "total": ZERO, "by_loan": {}}
            for loan, dates, vals in points_per_loan:
                i = bisect_right(dates, month_end)
                v = vals[i - 1] if i else ZERO
                point["by_loan"][str(loan.id)] = v
                point["total"] += v
            balance.append(point)
            m = add_months(m, 1)

    months = sorted(set(actual_by_month) | set(planned_by_month))
    return {
        "monthly": [{"period": k, **v} for k, v in sorted(monthly.items())],
        "yearly": [{"period": k, **v} for k, v in sorted(yearly.items())],
        "financial_year": [{"period": k, **v} for k, v in sorted(fy.items())],
        "distribution": distribution,
        "balance": balance,
        "actual_vs_planned": [
            {"period": m, "planned": planned_by_month[m], "actual": actual_by_month[m],
             "difference": actual_by_month[m] - planned_by_month[m]} for m in months
        ],
        "loans": [
            {"id": a.loan.id, "name": a.loan.name, "principal_repaid": a.metrics["principal_repaid"],
             "interest_paid": a.metrics["interest_paid"], "outstanding_principal": a.metrics["outstanding_principal"],
             "progress_percent": a.metrics["progress_percent"], "status": a.loan.status}
            for a in analyses
        ],
    }
