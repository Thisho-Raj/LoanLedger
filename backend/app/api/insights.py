import re
import uuid
from datetime import date, datetime, timezone
from typing import Literal

from fastapi import APIRouter, Depends, HTTPException, Query, Response
from sqlalchemy import select, update
from sqlalchemy.orm import Session

from ..db import get_db
from ..models import Reminder, User, UserPreferences
from ..security import current_user
from ..services import reports as R
from ..services.analytics import analyze_all, dashboard, series
from ..services.notifications import generate_for_user
from .common import out

router = APIRouter(tags=["insights"])


@router.get("/dashboard")
def get_dashboard(user: User = Depends(current_user), db: Session = Depends(get_db)):
    analyses = analyze_all(db, user.id)
    return out({**dashboard(analyses), "series": series(analyses)})


@router.get("/analytics")
def get_analytics(
    loan_id: list[uuid.UUID] = Query(default_factory=list),
    date_from: date | None = None,
    date_to: date | None = None,
    include_archived: bool = False,
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    return out(series(analyze_all(db, user.id, include_archived, loan_id or None), date_from, date_to))


@router.get("/reports")
def list_reports(_: User = Depends(current_user)):
    return out([{"key": k, "title": v} for k, v in R.REPORTS.items()])


@router.get("/reports/{key}")
def get_report(
    key: str,
    loan_id: list[uuid.UUID] = Query(default_factory=list),
    txn_type: str | None = Query(None, pattern=r"^[a-z_]+$"),
    date_from: date | None = None,
    date_to: date | None = None,
    year_basis: Literal["calendar", "financial"] = "calendar",
    include_archived: bool = True,
    format: Literal["json", "csv", "pdf"] = "json",
    user: User = Depends(current_user),
    db: Session = Depends(get_db),
):
    if key not in R.REPORTS:
        raise HTTPException(404, "Unknown report")
    if date_from and date_to and date_from > date_to:
        raise HTTPException(422, "Start date is after end date")
    rep = R.build(key, analyze_all(db, user.id, include_archived, loan_id or None), date_from, date_to,
                  txn_type, year_basis)
    parts = [x for x in (date_from and f"from {date_from}", date_to and f"to {date_to}") if x]
    rep.subtitle = " ".join(parts)
    fname = re.sub(r"[^a-z0-9_]+", "-", f"loanledger_{key}_{date.today().isoformat()}")
    if format == "csv":
        return Response(R.to_csv(rep), media_type="text/csv; charset=utf-8",
                        headers={"Content-Disposition": f'attachment; filename="{fname}.csv"'})
    if format == "pdf":
        prefs = db.get(UserPreferences, user.id)
        pdf = R.to_pdf(rep, prefs.currency if prefs else "INR")
        return Response(pdf, media_type="application/pdf",
                        headers={"Content-Disposition": f'attachment; filename="{fname}.pdf"'})
    return out({"key": rep.key, "title": rep.title, "subtitle": rep.subtitle,
                "columns": [{"key": c.key, "label": c.label, "kind": c.kind} for c in rep.columns],
                "rows": rep.rows, "totals": rep.totals})


# ---------------------------------------------------------------- notifications
@router.get("/notifications")
def notifications(refresh: bool = True, unread_only: bool = False, user: User = Depends(current_user),
                  db: Session = Depends(get_db)):
    if refresh:
        generate_for_user(db, user.id)
        db.commit()
    q = select(Reminder).where(Reminder.user_id == user.id)
    if unread_only:
        q = q.where(Reminder.read_at.is_(None))
    rows = list(db.scalars(q.order_by(Reminder.created_at.desc()).limit(100)))
    unread = sum(1 for r in rows if r.read_at is None)
    return out({"unread": unread, "items": [
        {"id": r.id, "loan_id": r.loan_id, "kind": r.kind, "title": r.title, "message": r.message,
         "due_date": r.due_date, "created_at": r.created_at, "read": r.read_at is not None} for r in rows]})


@router.post("/notifications/{item_id}/read", status_code=204)
def mark_read(item_id: uuid.UUID, user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(update(Reminder).where(Reminder.id == item_id, Reminder.user_id == user.id)
               .values(read_at=datetime.now(timezone.utc)))
    db.commit()
    return Response(status_code=204)


@router.post("/notifications/read-all", status_code=204)
def mark_all_read(user: User = Depends(current_user), db: Session = Depends(get_db)):
    db.execute(update(Reminder).where(Reminder.user_id == user.id, Reminder.read_at.is_(None))
               .values(read_at=datetime.now(timezone.utc)))
    db.commit()
    return Response(status_code=204)
