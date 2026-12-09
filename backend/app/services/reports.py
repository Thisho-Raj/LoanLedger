"""Tabular reports with CSV and PDF rendering."""

from __future__ import annotations

import csv
import io
from dataclasses import dataclass
from datetime import date
from decimal import Decimal

from ..engine.money import ZERO, money
from .analytics import fiscal_year, series
from .loans import LoanAnalysis

REPORTS = {
    "monthly_summary": "Monthly repayment summary",
    "annual_summary": "Annual repayment summary",
    "principal_history": "Principal repayment history",
    "interest_history": "Interest payment history",
    "loan_interest": "Loan-wise interest expense",
    "outstanding_trend": "Outstanding debt trend",
    "payment_history": "Payment history",
    "closure_summary": "Loan closure summary",
    "actual_vs_projected": "Actual vs projected repayments",
}


@dataclass
class Column:
    key: str
    label: str
    kind: str = "text"  # text|money|date|number|percent


@dataclass
class Report:
    key: str
    title: str
    columns: list[Column]
    rows: list[dict]
    totals: dict | None = None
    subtitle: str = ""


def _payment_rows(analyses: list[LoanAnalysis], start, end, txn_type):
    for a in analyses:
        txns = {str(t.id): t for t in a.loan.transactions}
        for r in a.ledger.rows:
            if r.kind != "payment" or r.excluded:
                continue
            if (start and r.date < start) or (end and r.date > end):
                continue
            if txn_type and r.txn_type != txn_type:
                continue
            yield a, r, txns.get(r.ref or "")


def build(key: str, analyses: list[LoanAnalysis], start: date | None, end: date | None,
          txn_type: str | None = None, year_basis: str = "calendar") -> Report:
    title = REPORTS[key]
    M = lambda k, l: Column(k, l, "money")  # noqa: E731

    if key in ("monthly_summary", "annual_summary"):
        buckets: dict[str, dict] = {}
        for _a, r, _t in _payment_rows(analyses, start, end, txn_type):
            if key == "monthly_summary":
                period = f"{r.date.year:04d}-{r.date.month:02d}"
            else:
                period = fiscal_year(r.date) if year_basis == "financial" else str(r.date.year)
            b = buckets.setdefault(period, {"period": period, "count": 0, "principal": ZERO,
                                            "interest": ZERO, "fees": ZERO, "total": ZERO})
            b["count"] += 1
            b["principal"] += r.principal_component
            b["interest"] += r.interest_component
            b["fees"] += r.fees_component
            b["total"] += r.amount
        rows = [buckets[k] for k in sorted(buckets)]
        cols = [Column("period", "Period"), Column("count", "Payments", "number"), M("principal", "Principal"),
                M("interest", "Interest"), M("fees", "Fees & penalties"), M("total", "Total paid")]
        return Report(key, title, cols, rows, _sum(rows, ("count", "principal", "interest", "fees", "total")))

    if key in ("principal_history", "interest_history", "payment_history"):
        rows = []
        for a, r, t in _payment_rows(analyses, start, end, txn_type):
            rows.append({
                "date": r.date, "loan": a.loan.name, "type": (r.txn_type or "").replace("_", " "),
                "amount": r.amount, "principal": r.principal_component, "interest": r.interest_component,
                "fees": r.fees_component, "balance_after": r.principal_after,
                "unpaid_interest_after": r.unpaid_interest_after,
                "verification": "verified" if r.verified else "estimated",
                "method": (t.payment_method if t else "").replace("_", " "), "reference": t.reference if t else "",
            })
        rows.sort(key=lambda x: x["date"])
        if key == "principal_history":
            cols = [Column("date", "Date", "date"), Column("loan", "Loan"), M("principal", "Principal repaid"),
                    M("balance_after", "Outstanding after"), Column("verification", "Source")]
            return Report(key, title, cols, rows, _sum(rows, ("principal",)))
        if key == "interest_history":
            cols = [Column("date", "Date", "date"), Column("loan", "Loan"), M("interest", "Interest paid"),
                    M("unpaid_interest_after", "Unpaid interest after"), Column("verification", "Source")]
            return Report(key, title, cols, rows, _sum(rows, ("interest",)))
        cols = [Column("date", "Date", "date"), Column("loan", "Loan"), Column("type", "Type"), M("amount", "Amount"),
                M("principal", "Principal"), M("interest", "Interest"), M("fees", "Fees"),
                M("balance_after", "Outstanding after"), Column("verification", "Source"),
                Column("method", "Method"), Column("reference", "Reference")]
        return Report(key, title, cols, rows, _sum(rows, ("amount", "principal", "interest", "fees")))

    if key == "loan_interest":
        rows = []
        for a in analyses:
            paid = sum((r.interest_component for _a, r, _t in _payment_rows([a], start, end, txn_type)), ZERO)
            rows.append({"loan": a.loan.name, "category": a.loan.category, "rate": a.metrics["current_rate"],
                         "interest_paid": paid, "remaining_interest": a.metrics["remaining_interest_estimate"],
                         "total_interest": paid + a.metrics["remaining_interest_estimate"]})
        cols = [Column("loan", "Loan"), Column("category", "Category"), Column("rate", "Rate %", "number"),
                M("interest_paid", "Interest paid (period)"), M("remaining_interest", "Remaining (est.)"),
                M("total_interest", "Paid + remaining")]
        return Report(key, title, cols, rows, _sum(rows, ("interest_paid", "remaining_interest", "total_interest")))

    if key == "outstanding_trend":
        s = series(analyses, start, end)
        rows = [{"month": p["month"], "outstanding": p["total"], "kind": "projected" if p["projected"] else "actual"}
                for p in s["balance"]]
        cols = [Column("month", "Month"), M("outstanding", "Outstanding principal"), Column("kind", "Basis")]
        return Report(key, title, cols, rows)

    if key == "closure_summary":
        rows = []
        for a in analyses:
            m = a.metrics
            rows.append({
                "loan": a.loan.name, "status": a.loan.status, "lender": a.loan.lender_name,
                "original": m["original_amount"], "total_paid": m["total_paid"], "interest_paid": m["interest_paid"],
                "outstanding": m["outstanding_principal"], "closure": m["estimated_closure_date"],
                "closure_basis": "actual" if a.loan.status == "closed" else "estimated",
            })
        cols = [Column("loan", "Loan"), Column("lender", "Lender"), Column("status", "Status"),
                M("original", "Original amount"), M("total_paid", "Total paid"), M("interest_paid", "Interest paid"),
                M("outstanding", "Outstanding"), Column("closure", "Closure date", "date"),
                Column("closure_basis", "Basis")]
        return Report(key, title, cols, rows, _sum(rows, ("original", "total_paid", "interest_paid", "outstanding")))

    if key == "actual_vs_projected":
        s = series(analyses, start, end)
        rows = [{"period": p["period"], "planned": p["planned"], "actual": p["actual"], "difference": p["difference"]}
                for p in s["actual_vs_planned"]]
        cols = [Column("period", "Month"), M("planned", "Scheduled"), M("actual", "Paid"), M("difference", "Difference")]
        return Report(key, title, cols, rows, _sum(rows, ("planned", "actual", "difference")))

    raise KeyError(key)


def _sum(rows, keys) -> dict:
    return {k: sum((r[k] for r in rows), ZERO if k != "count" else 0) for k in keys}


def _fmt(v, kind: str) -> str:
    if v is None:
        return ""
    if kind == "money" and isinstance(v, Decimal):
        return f"{money(v):.2f}"
    if isinstance(v, date):
        return v.isoformat()
    return str(v)


def to_csv(rep: Report) -> str:
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow([c.label for c in rep.columns])
    for r in rep.rows:
        w.writerow([_safe_cell(_fmt(r.get(c.key), c.kind)) for c in rep.columns])
    if rep.totals:
        w.writerow([("Total" if i == 0 else _fmt(rep.totals.get(c.key), c.kind)) for i, c in enumerate(rep.columns)])
    return buf.getvalue()


def _safe_cell(s: str) -> str:
    """Neutralise spreadsheet formula injection in user-entered text."""
    if s and s[0] in "=+@\t\r" and not _is_number(s):
        return "'" + s
    if s.startswith("-") and not _is_number(s):
        return "'" + s
    return s


def _is_number(s: str) -> bool:
    try:
        Decimal(s)
        return True
    except Exception:
        return False


def _group(s: str) -> str:
    """Indian digit grouping: 12,34,567.89"""
    neg = s.startswith("-")
    s = s.lstrip("-")
    whole, _, frac = s.partition(".")
    if len(whole) > 3:
        head, tail = whole[:-3], whole[-3:]
        parts = []
        while len(head) > 2:
            parts.insert(0, head[-2:])
            head = head[:-2]
        if head:
            parts.insert(0, head)
        whole = ",".join(parts + [tail])
    return ("-" if neg else "") + whole + ("." + frac if frac else "")


def to_pdf(rep: Report, currency: str = "INR", owner: str = "") -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.lib.units import mm
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    buf = io.BytesIO()
    wide = len(rep.columns) > 6
    doc = SimpleDocTemplate(buf, pagesize=landscape(A4) if wide else A4, leftMargin=14 * mm, rightMargin=14 * mm,
                            topMargin=14 * mm, bottomMargin=14 * mm, title=rep.title, author="LoanLedger")
    styles = getSampleStyleSheet()
    story = [Paragraph(rep.title, styles["Title"])]
    meta = f"Generated {date.today().isoformat()} · amounts in {currency}"
    if rep.subtitle:
        meta = rep.subtitle + " · " + meta
    story += [Paragraph(meta, styles["Normal"]), Spacer(1, 6 * mm)]

    def cell(v, kind):
        t = _fmt(v, kind)
        return _group(t) if kind == "money" and t else t

    data = [[c.label for c in rep.columns]]
    data += [[cell(r.get(c.key), c.kind) for c in rep.columns] for r in rep.rows]
    if rep.totals:
        data.append([("Total" if i == 0 else cell(rep.totals.get(c.key), c.kind)) for i, c in enumerate(rep.columns)])
    if len(data) == 1:
        data.append(["No data for the selected filters"] + [""] * (len(rep.columns) - 1))

    table = Table(data, repeatRows=1)
    style = [
        ("FONTNAME", (0, 0), (-1, 0), "Helvetica-Bold"),
        ("FONTSIZE", (0, 0), (-1, -1), 8),
        ("LINEBELOW", (0, 0), (-1, 0), 0.6, colors.HexColor("#1f2933")),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.HexColor("#f4f5f2")]),
        ("VALIGN", (0, 0), (-1, -1), "MIDDLE"),
        ("TOPPADDING", (0, 0), (-1, -1), 3),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 3),
    ]
    for i, c in enumerate(rep.columns):
        if c.kind in ("money", "number", "percent"):
            style.append(("ALIGN", (i, 0), (i, -1), "RIGHT"))
    if rep.totals:
        style += [("FONTNAME", (0, -1), (-1, -1), "Helvetica-Bold"),
                  ("LINEABOVE", (0, -1), (-1, -1), 0.6, colors.HexColor("#1f2933"))]
    table.setStyle(TableStyle(style))
    story.append(table)
    doc.build(story)
    return buf.getvalue()
