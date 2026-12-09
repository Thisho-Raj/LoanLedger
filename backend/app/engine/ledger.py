"""Ledger replay: derive balances from the event history.

Nothing here reads a stored balance. Given the loan terms and its events, the
replay reproduces principal, unpaid interest, fees due and lifetime totals as of
any date.
"""

from __future__ import annotations

from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from .dates import boundaries_between
from .interest import RateSchedule, accrue, interest_base
from .money import ZERO, clamp0, money
from .types import (
    AccrualSegment,
    CapitalizationEvent,
    ChargeEvent,
    DisbursementEvent,
    LedgerResult,
    LedgerRow,
    LedgerTotals,
    LoanState,
    LoanTerms,
    PaymentEvent,
)

# Same-day processing order.
_PRIO = {"disbursement": 0, "rate_change": 1, "charge": 2, "payment": 3, "capitalization": 3, "auto_cap": 4}

TYPE_TARGETS = {
    "additional_principal": ("principal",),
    "principal_only": ("principal",),
    "interest_only": ("interest",),
    "fee_payment": ("fees",),
}

TYPE_LABELS = {
    "emi": "EMI payment",
    "partial_payment": "Partial payment",
    "additional_principal": "Additional principal",
    "lump_sum_prepayment": "Lump-sum prepayment",
    "interest_only": "Interest-only payment",
    "principal_only": "Principal-only payment",
    "late_payment": "Late payment",
    "fee_payment": "Fee / penalty payment",
    "closure_payment": "Loan closure payment",
    "interest_capitalization": "Interest capitalisation",
}


@dataclass
class Allocation:
    principal: Decimal = ZERO
    interest: Decimal = ZERO
    fees: Decimal = ZERO
    excess: Decimal = ZERO


def allocate(amount: Decimal, dues: dict[str, Decimal], order: Sequence[str], txn_type: str) -> Allocation:
    """Split a payment across buckets in the lender's order, restricted by type."""
    targets = TYPE_TARGETS.get(txn_type, tuple(order))
    remaining = money(amount)
    parts = {"principal": ZERO, "interest": ZERO, "fees": ZERO}
    for bucket in order:
        if bucket not in targets or remaining <= ZERO:
            continue
        take = min(remaining, clamp0(dues.get(bucket, ZERO)))
        parts[bucket] = take
        remaining -= take
    return Allocation(parts["principal"], parts["interest"], parts["fees"], remaining)


def _dues(state: LoanState) -> dict[str, Decimal]:
    return {
        "principal": state.principal,
        "interest": money(clamp0(state.accrued)),
        "fees": money(state.fees_due),
    }


def apply_payment(state: LoanState, ev: PaymentEvent, terms: LoanTerms, row: LedgerRow) -> None:
    """Mutates ``state`` and fills the row's components."""
    if ev.manual:
        p = money(ev.principal or ZERO)
        i = money(ev.interest or ZERO)
        f = money(ev.fees or ZERO)
        excess = money(ev.amount) - p - i - f
        if excess < ZERO:  # validated upstream; defend anyway
            excess = ZERO
        alloc = Allocation(p, i, f, excess)
    else:
        alloc = allocate(ev.amount, _dues(state), terms.allocation_order, ev.txn_type)

    # Fees
    state.fees_due -= alloc.fees
    if state.fees_due < ZERO:
        row.warnings.append("fees_exceed_recorded_charges")
        state.fees_due = ZERO

    # Interest: bank figure wins; never carry negative unpaid interest.
    due = money(clamp0(state.accrued))
    if alloc.interest >= due:
        row.interest_adjustment = alloc.interest - due
        state.accrued = ZERO
    else:
        state.accrued -= alloc.interest

    # Principal
    principal_paid = alloc.principal
    if principal_paid > state.principal:
        alloc.excess += principal_paid - state.principal
        principal_paid = state.principal
    state.principal -= principal_paid

    if ev.reported_principal_after is not None:
        reported = money(ev.reported_principal_after)
        row.reconciliation_adjustment = reported - state.principal
        state.principal = reported

    row.principal_component = principal_paid
    row.interest_component = alloc.interest
    row.fees_component = alloc.fees
    row.excess = alloc.excess
    if alloc.excess > ZERO:
        row.warnings.append("overpayment")
    if not ev.manual and ev.txn_type not in TYPE_TARGETS and alloc.interest < due:
        row.warnings.append("insufficient_for_interest")
    if ev.txn_type == "closure_payment" and (state.principal > ZERO or money(clamp0(state.accrued)) > ZERO):
        row.warnings.append("closure_payment_did_not_close_loan")


def replay(
    terms: LoanTerms,
    disbursements: Sequence[DisbursementEvent] = (),
    payments: Sequence[PaymentEvent] = (),
    charges: Sequence[ChargeEvent] = (),
    capitalizations: Sequence[CapitalizationEvent] = (),
    as_of: date | None = None,
    upfront_fees: Decimal = ZERO,
) -> LedgerResult:
    """Replay every event up to and including ``as_of`` (default: last event)."""
    rates = RateSchedule.for_terms(terms)
    events: list[tuple[date, int, int, str, object]] = []
    for i, d in enumerate(disbursements):
        events.append((d.date, _PRIO["disbursement"], i, "disbursement", d))
    for i, (d, r) in enumerate(terms.rate_changes):
        events.append((d, _PRIO["rate_change"], i, "rate_change", r))
    for i, c in enumerate(charges):
        events.append((c.date, _PRIO["charge"], i, "charge", c))
    for p in payments:
        events.append((p.date, _PRIO["payment"], p.seq, "payment", p))
    for c in capitalizations:
        events.append((c.date, _PRIO["capitalization"], c.seq, "capitalization", c))

    if terms.opening_date is not None:
        start = terms.opening_date
    elif disbursements:
        start = min(d.date for d in disbursements)
    else:
        return LedgerResult([], LoanState(as_of or date.today()), LedgerTotals(), [], False)

    last_event = max((e[0] for e in events), default=start)
    end = as_of or max(last_event, start)

    # Synthetic capitalisation events.
    cap_freq = terms.capitalization_schedule
    if cap_freq:
        for b in boundaries_between(terms.repayment_start_date, cap_freq, start, end + _one_day()):
            events.append((b, _PRIO["auto_cap"], 0, "auto_cap", "periodic"))
    mor_end = terms.moratorium_end
    if mor_end and terms.moratorium_interest == "capitalize" and start < mor_end <= end:
        events.append((mor_end, _PRIO["auto_cap"], 1, "auto_cap", "moratorium"))

    events.sort(key=lambda e: (e[0], e[1], e[2]))

    state = LoanState(start)
    totals = LedgerTotals(total_paid=ZERO)
    rows: list[LedgerRow] = []
    segments: list[AccrualSegment] = []

    if terms.opening_date is not None:
        state.principal = money(terms.opening_principal)
        state.accrued = money(terms.opening_interest)
        # Flat-interest base counts disbursements before the opening date.
        state.disbursed = sum((d.amount for d in disbursements if d.date <= start), ZERO) or state.principal
        rows.append(
            LedgerRow(
                date=start,
                kind="opening",
                ref=None,
                description="Opening balance (imported)",
                principal_after=state.principal,
                unpaid_interest_after=money(state.accrued),
                rate=rates.rate_on(start),
            )
        )

    totals.fees_paid = money(upfront_fees)

    for ev_date, _prio, _seq, kind, payload in events:
        if ev_date > end:
            continue
        if terms.opening_date is not None and ev_date <= terms.opening_date and kind != "auto_cap":
            if kind != "rate_change":
                rows.append(_excluded_row(ev_date, kind, payload, rates))
            continue

        interest = accrue(interest_base(terms, state), state.date, ev_date, terms, rates, segments)
        state.accrued += interest
        state.date = ev_date
        before = state.principal
        rate = rates.rate_on(ev_date)

        if kind == "disbursement":
            d: DisbursementEvent = payload  # type: ignore[assignment]
            state.principal += money(d.amount)
            state.disbursed += money(d.amount)
            totals.disbursed += money(d.amount)
            row = LedgerRow(ev_date, "disbursement", d.ref, "Disbursement", amount=money(d.amount))
        elif kind == "rate_change":
            row = LedgerRow(ev_date, "rate_change", None, f"Interest rate changed to {payload}%")
        elif kind == "charge":
            c: ChargeEvent = payload  # type: ignore[assignment]
            amt = money(c.amount)
            totals.charges_levied += amt
            if c.capitalized:
                state.principal += amt
                desc = f"Charge ({c.kind.replace('_', ' ')}) added to principal"
            else:
                state.fees_due += amt
                desc = f"Charge ({c.kind.replace('_', ' ')})"
            row = LedgerRow(ev_date, "charge", c.ref, desc, amount=amt)
        elif kind == "payment":
            p: PaymentEvent = payload  # type: ignore[assignment]
            row = LedgerRow(
                ev_date,
                "payment",
                p.ref,
                TYPE_LABELS.get(p.txn_type, p.txn_type),
                amount=money(p.amount),
                txn_type=p.txn_type,
                verified=p.verified,
            )
            apply_payment(state, p, terms, row)
            totals.total_paid += row.amount
            totals.principal_repaid += row.principal_component
            totals.interest_paid += row.interest_component
            totals.fees_paid += row.fees_component
            totals.excess += row.excess
        elif kind == "capitalization":
            c2: CapitalizationEvent = payload  # type: ignore[assignment]
            due = money(clamp0(state.accrued))
            amt = money(c2.amount) if c2.amount is not None else due
            row = LedgerRow(
                ev_date, "capitalization", c2.ref, TYPE_LABELS["interest_capitalization"],
                amount=amt, txn_type="interest_capitalization",
            )
            if amt > due:
                row.interest_adjustment = amt - due
            state.principal += amt
            state.accrued = ZERO if amt >= due else state.accrued - amt
            totals.interest_capitalized += amt
        else:  # auto_cap
            amt = money(clamp0(state.accrued))
            if amt <= ZERO:
                continue
            state.principal += amt
            state.accrued -= amt
            totals.interest_capitalized += amt
            label = "Moratorium interest capitalised" if payload == "moratorium" else "Unpaid interest capitalised"
            row = LedgerRow(ev_date, "auto_capitalization", None, label, amount=amt)

        row.interest_accrued = money(interest)
        row.principal_before = before
        row.principal_after = state.principal
        row.unpaid_interest_after = money(clamp0(state.accrued))
        row.fees_due_after = money(state.fees_due)
        row.rate = rate
        rows.append(row)

    # Accrue up to as_of so "accrued unpaid interest" is current.
    if end > state.date:
        state.accrued += accrue(interest_base(terms, state), state.date, end, terms, rates, segments)
        state.date = end

    return LedgerResult(rows, state, totals, segments, True)


def _excluded_row(d: date, kind: str, payload: object, rates: RateSchedule) -> LedgerRow:
    amount = getattr(payload, "amount", None) or ZERO
    txn_type = getattr(payload, "txn_type", None)
    desc = TYPE_LABELS.get(txn_type or "", kind.replace("_", " ").capitalize())
    return LedgerRow(
        d, kind, getattr(payload, "ref", None), f"{desc} (before opening balance)",
        amount=money(amount), txn_type=txn_type, excluded=True, rate=rates.rate_on(d),
    )


def _one_day():
    from datetime import timedelta

    return timedelta(days=1)
