"""Calendar helpers: repayment periods anchored on a date, day counts."""

from __future__ import annotations

import calendar
from datetime import date, timedelta

MONTH_STEP = {"monthly": 1, "quarterly": 3, "half_yearly": 6, "yearly": 12}
DAY_STEP = {"weekly": 7, "fortnightly": 14}
PERIODS_PER_YEAR = {
    "monthly": 12,
    "quarterly": 4,
    "half_yearly": 2,
    "yearly": 1,
    "fortnightly": 26,
    "weekly": 52,
}
FREQUENCIES = tuple(PERIODS_PER_YEAR)


def add_months(d: date, months: int, day: int | None = None) -> date:
    """Add months keeping ``day`` (default d.day), clamped to the month's length."""
    total = d.year * 12 + (d.month - 1) + months
    year, month = divmod(total, 12)
    month += 1
    want = day if day is not None else d.day
    return date(year, month, min(want, calendar.monthrange(year, month)[1]))


def step(anchor: date, freq: str, k: int) -> date:
    """The k-th period boundary from ``anchor`` (k may be negative). No drift: always
    computed from the anchor, so 31 Jan → 28/29 Feb → 31 Mar."""
    if freq in MONTH_STEP:
        return add_months(anchor, k * MONTH_STEP[freq], anchor.day)
    if freq in DAY_STEP:
        return anchor + timedelta(days=k * DAY_STEP[freq])
    raise ValueError(f"unknown frequency {freq!r}")


def period_index(anchor: date, freq: str, d: date) -> int:
    """Largest k with step(anchor, freq, k) <= d."""
    if freq in DAY_STEP:
        return (d - anchor).days // DAY_STEP[freq]
    m = MONTH_STEP[freq]
    months = (d.year - anchor.year) * 12 + (d.month - anchor.month)
    k = months // m
    while step(anchor, freq, k + 1) <= d:
        k += 1
    while step(anchor, freq, k) > d:
        k -= 1
    return k


def period_containing(anchor: date, freq: str, d: date) -> tuple[date, date]:
    k = period_index(anchor, freq, d)
    return step(anchor, freq, k), step(anchor, freq, k + 1)


def boundaries_between(anchor: date, freq: str, start: date, end: date) -> list[date]:
    """Period boundaries strictly inside (start, end)."""
    out: list[date] = []
    k = period_index(anchor, freq, start) + 1
    while True:
        b = step(anchor, freq, k)
        if b >= end:
            return out
        out.append(b)
        k += 1


def boundaries_after(anchor: date, freq: str, after: date, count: int) -> list[date]:
    """The next ``count`` boundaries strictly after ``after``."""
    k = period_index(anchor, freq, after) + 1
    return [step(anchor, freq, k + i) for i in range(count)]


def year_length(year: int) -> int:
    return 366 if calendar.isleap(year) else 365


def months_between(a: date, b: date) -> int:
    """Whole calendar months from a to b (b >= a)."""
    months = (b.year - a.year) * 12 + (b.month - a.month)
    if b.day < a.day and b.day != calendar.monthrange(b.year, b.month)[1]:
        months -= 1
    return months
