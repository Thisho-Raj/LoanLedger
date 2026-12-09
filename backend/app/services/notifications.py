"""In-app reminders derived from loan state. Idempotent via (user_id, dedupe_key)."""

from __future__ import annotations

import logging
import uuid
from datetime import timedelta

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.orm import Session

from ..engine.money import money
from ..models import Reminder, User, UserPreferences
from .analytics import analyze_all
from .loans import today

log = logging.getLogger("loanledger.reminders")
MILESTONES = (25, 50, 75)


def _fmt(amount) -> str:
    return f"{money(amount):,.2f}"


def generate_for_user(db: Session, user_id: uuid.UUID) -> int:
    prefs = db.get(UserPreferences, user_id) or UserPreferences(user_id=user_id)
    t = today()
    items: list[dict] = []
    for a in analyze_all(db, user_id):
        loan = a.loan
        lid = str(loan.id)
        if prefs.notify_upcoming and loan.status == "active":
            nd, na = a.metrics["next_payment_date"], a.metrics["next_payment_amount"]
            if nd and t <= nd <= t + timedelta(days=prefs.reminder_days_before):
                items.append(dict(kind="upcoming_emi", loan_id=loan.id, due_date=nd, dedupe_key=f"upcoming:{lid}:{nd}",
                                  title=f"{loan.name}: payment due {nd.strftime('%d %b')}",
                                  message=f"Scheduled payment of {prefs.currency} {_fmt(na)} is due on {nd.strftime('%d %b %Y')}."))
        if prefs.notify_overdue:
            for d in a.due:
                if d.status in ("overdue", "partial"):
                    items.append(dict(kind="overdue", loan_id=loan.id, due_date=d.due_date,
                                      dedupe_key=f"overdue:{lid}:{d.due_date}",
                                      title=f"{loan.name}: instalment overdue",
                                      message=f"Instalment {d.index} due {d.due_date.strftime('%d %b %Y')} has "
                                              f"{prefs.currency} {_fmt(d.scheduled - d.paid)} unpaid."))
        if prefs.notify_rate_change:
            for rc in loan.rate_changes:
                if t - timedelta(days=30) <= rc.effective_date <= t + timedelta(days=30):
                    items.append(dict(kind="rate_change", loan_id=loan.id, due_date=rc.effective_date,
                                      dedupe_key=f"rate:{lid}:{rc.id}",
                                      title=f"{loan.name}: rate changes to {rc.annual_rate.normalize()}%",
                                      message=f"New rate effective {rc.effective_date.strftime('%d %b %Y')}. "
                                              "Projections have been recalculated."))
        if prefs.notify_milestones:
            for m in MILESTONES:
                if a.metrics["progress_percent"] >= m and loan.status == "active":
                    items.append(dict(kind="milestone", loan_id=loan.id, due_date=None,
                                      dedupe_key=f"milestone:{lid}:{m}",
                                      title=f"{loan.name}: {m}% of principal repaid",
                                      message=f"You have repaid {prefs.currency} {_fmt(a.metrics['principal_repaid'])} of principal."))
        if prefs.notify_closure and loan.status == "closed":
            items.append(dict(kind="closure", loan_id=loan.id, due_date=loan.closed_on,
                              dedupe_key=f"closure:{lid}", title=f"{loan.name} is fully repaid",
                              message="No principal or interest remains outstanding on this loan."))
    if not items:
        return 0
    stmt = pg_insert(Reminder).values([{**i, "id": uuid.uuid4(), "user_id": user_id} for i in items])
    res = db.execute(stmt.on_conflict_do_nothing(index_elements=["user_id", "dedupe_key"]))
    return res.rowcount or 0


def generate_all(session_factory) -> None:
    """Background sweep across users; each user in its own transaction."""
    with session_factory() as db:
        user_ids = list(db.scalars(select(User.id)))
    for uid in user_ids:
        with session_factory() as db:
            try:
                generate_for_user(db, uid)
                db.commit()
            except Exception:  # keep the sweep going; never log financial values
                db.rollback()
                log.exception("reminder generation failed for a user")
