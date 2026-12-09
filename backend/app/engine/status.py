"""Instalment status by cumulative matching of payments against the schedule."""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date, timedelta
from decimal import Decimal

from .money import ZERO

TOLERANCE = Decimal("1.00")


@dataclass
class DueStatus:
    index: int
    due_date: date
    scheduled: Decimal
    paid: Decimal  # amount attributed to this instalment so far
    status: str  # paid|paid_late|partial|overdue|upcoming
    settled_on: date | None


def instalment_status(
    schedule: Sequence[tuple[date, Decimal]],
    payments: Sequence[tuple[date, Decimal]],
    today: date,
    grace_days: int = 0,
) -> list[DueStatus]:
    pays = sorted(payments)
    paid_total = sum((a for _, a in pays), ZERO)
    out: list[DueStatus] = []
    cum_sched = ZERO
    for i, (due, amount) in enumerate(schedule, start=1):
        prev_cum = cum_sched
        cum_sched += amount
        target = cum_sched - TOLERANCE
        settled = None
        running = ZERO
        for d, a in pays:
            running += a
            if running >= target:
                settled = d
                break
        attributed = min(max(paid_total - prev_cum, ZERO), amount)
        deadline = due + timedelta(days=grace_days)
        if settled is not None:
            status = "paid" if settled <= deadline else "paid_late"
        elif today <= deadline:
            status = "upcoming"
        elif attributed > ZERO:
            status = "partial"
        else:
            status = "overdue"
        out.append(DueStatus(i, due, amount, attributed, status, settled))
    return out
