"""Decimal helpers. All monetary arithmetic in the engine goes through here."""

from __future__ import annotations

import decimal
from decimal import ROUND_HALF_UP, Decimal

# Threads copy DefaultContext when first touched; the current thread uses getcontext().
decimal.DefaultContext.prec = 34
decimal.getcontext().prec = 34

ZERO = Decimal("0")
ONE = Decimal("1")
HUNDRED = Decimal("100")
CENT = Decimal("0.01")

Number = Decimal | int | str


def D(value: Number | float | None) -> Decimal:
    """Convert to Decimal. Floats go through ``str`` to avoid binary artefacts."""
    if value is None:
        return ZERO
    if isinstance(value, Decimal):
        return value
    if isinstance(value, float):
        return Decimal(str(value))
    return Decimal(value)


def money(value: Number | float) -> Decimal:
    """Round to paise (2 dp) using half-up, the convention used on bank statements."""
    return D(value).quantize(CENT, rounding=ROUND_HALF_UP)


def clamp0(value: Decimal) -> Decimal:
    return value if value > ZERO else ZERO
