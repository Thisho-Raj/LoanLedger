"""Standalone calculator. Needs a session (rate limiting / no anonymous compute) but stores nothing."""

from fastapi import APIRouter, Depends, HTTPException

from .. import schemas as S
from ..engine import calculator as C
from ..engine.dates import MONTH_STEP
from ..engine.formulas import FormulaError
from ..models import User
from ..security import current_user
from .common import out

router = APIRouter(prefix="/calculator", tags=["calculator"])


def _n(months: int, freq: str) -> int:
    step = MONTH_STEP[freq]
    if months % step:
        raise HTTPException(422, f"Tenure must be a multiple of {step} months for this frequency")
    return months // step


def _sched(res) -> list[dict]:
    return [{"index": r.index, "date": r.date, "opening": r.opening_principal, "payment": r.payment,
             "interest": r.interest, "principal": r.principal, "closing": r.closing_principal,
             "cumulative_interest": r.cumulative_interest, "cumulative_principal": r.cumulative_principal}
            for r in res.rows if r.kind == "instalment"]


@router.post("/emi")
def emi(body: S.CalcEmiIn, _: User = Depends(current_user)):
    try:
        n = _n(body.tenure_months, body.frequency)
        if body.repayment_method == "equal_principal":
            res = C.schedule(body.principal, body.annual_rate, n, body.frequency, method="equal_principal")
            first = res.rows[0].payment if res.rows else None
            return out({"emi": first, "first_payment": first, "last_payment": res.rows[-1].payment if res.rows else None,
                        "instalments": res.instalment_count, "total_interest": res.total_interest,
                        "total_payment": res.total_payment, "schedule": _sched(res)})
        s = C.emi_summary(body.principal, body.annual_rate, n, body.frequency, body.interest_method)
        return out({"emi": s["emi"], "instalments": s["instalments"], "total_interest": s["total_interest"],
                    "total_payment": s["total_payment"], "schedule": _sched(s["schedule"])})
    except FormulaError as e:
        raise HTTPException(422, str(e)) from None


@router.post("/tenure")
def tenure(body: S.CalcTenureIn, _: User = Depends(current_user)):
    try:
        s = C.tenure_summary(body.principal, body.annual_rate, body.payment, body.frequency)
    except FormulaError as e:
        raise HTTPException(422, str(e)) from None
    return out({k: v for k, v in s.items() if k != "schedule"} | {"schedule": _sched(s["schedule"])})


@router.post("/affordability")
def affordability(body: S.CalcAffordIn, _: User = Depends(current_user)):
    try:
        n = _n(body.tenure_months, body.frequency)
        s = C.affordability_summary(body.payment, body.annual_rate, n, body.frequency)
    except FormulaError as e:
        raise HTTPException(422, str(e)) from None
    return out({k: v for k, v in s.items() if k != "schedule"} | {"schedule": _sched(s["schedule"])})


@router.post("/interest")
def interest(body: S.CalcInterestIn, _: User = Depends(current_user)):
    s = C.interest_summary(body.principal, body.annual_rate, body.years, body.compounding)
    s["effective_rates"] = C.effective_rate_summary(body.annual_rate)
    return out(s)
