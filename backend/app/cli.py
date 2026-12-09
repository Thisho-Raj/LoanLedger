"""Maintenance commands.

    python -m app.cli seed-demo [--email demo@loanledger.app] [--password Demo-pass-2024]
    python -m app.cli create-user --login NAME [--display-name NAME] [--allow-weak-password]
    python -m app.cli recalc-all

create-user reads the password from LL_NEW_PASSWORD or prompts for it, so it never
lands in shell history. --allow-weak-password skips the strength rule for this one
account only; sign-up and password changes keep enforcing it.
"""

from __future__ import annotations

import argparse
from datetime import date, timedelta
from decimal import Decimal

from sqlalchemy import select

from .db import SessionLocal
from .engine.dates import add_months
from .models import InterestRateChange, Loan, LoanCharge, LoanConfiguration, LoanDisbursement, RepaymentTransaction, User, UserPreferences
from .security import hash_password
from .services.loans import analyze, recalculate


def _pay_plan(db, loan: Loan, user: User, until: date, skip: set[int] = frozenset(), late: dict[int, int] = None,
              method="auto_debit") -> None:
    """Record the loan's planned instalments up to ``until`` as estimated EMI payments."""
    late = late or {}
    a = analyze(loan)
    seq = max((t.seq for t in loan.transactions), default=0)
    for i, r in enumerate([r for r in a.plan.rows if r.kind in ("instalment", "moratorium_interest")], start=1):
        if r.date > until:
            break
        if i in skip:
            continue
        seq += 1
        d = r.date + timedelta(days=late.get(i, 0))
        loan.transactions.append(RepaymentTransaction(
            user_id=user.id, seq=seq, txn_date=d, txn_type="late_payment" if i in late else "emi",
            amount=r.payment, payment_method=method, reference=f"NACH{d:%y%m%d}{i:03d}"))
    recalculate(db, loan)


def seed_demo(email: str, password: str) -> None:
    today = date.today()
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == email)):
            print(f"{email} already exists; nothing done.")
            return
        user = User(email=email, password_hash=hash_password(password), display_name="Demo borrower")
        user.preferences = UserPreferences()
        db.add(user)
        db.flush()

        # 1. Home loan: floating rate with resets, a lump-sum prepayment, one late EMI.
        start = add_months(today, -38).replace(day=5)
        home = Loan(user_id=user.id, name="Home loan — Whitefield flat", category="home", lender_name="Kaveri Housing Finance",
                    original_principal=Decimal("4500000"), notes="Floating rate linked to repo.")
        home.config = LoanConfiguration(annual_rate=Decimal("8.40"), rate_type="floating", tenure_months=240,
                                        repayment_start_date=add_months(start, 1), emi_due_day=5,
                                        accrual_basis="monthly", processing_fee=Decimal("11800"),
                                        prepayment_policy="reduce_tenure")
        home.disbursements = [LoanDisbursement(disbursement_date=start, amount=Decimal("4500000"), reference="DISB-1")]
        home.rate_changes = [
            InterestRateChange(effective_date=add_months(start, 14), annual_rate=Decimal("8.90"), reason="Repo rate hike"),
            InterestRateChange(effective_date=add_months(start, 29), annual_rate=Decimal("8.65"), reason="Repo rate cut"),
        ]
        db.add(home)
        db.flush()
        _pay_plan(db, home, user, today, late={9: 6})
        home.transactions.append(RepaymentTransaction(
            user_id=user.id, seq=999, txn_date=add_months(start, 24) + timedelta(days=10),
            txn_type="lump_sum_prepayment", amount=Decimal("300000"), payment_method="bank_transfer",
            reference="PREPAY-BONUS", notes="Annual bonus"))
        recalculate(db, home)

        # 2. Education loan: tranche disbursements, moratorium interest capitalised, repayments started.
        ed_start = add_months(today, -60).replace(day=15)
        edu = Loan(user_id=user.id, name="Education loan — MS", category="education", lender_name="Union Scholars Bank",
                   original_principal=Decimal("1800000"))
        edu.config = LoanConfiguration(annual_rate=Decimal("9.25"), tenure_months=120, accrual_basis="daily",
                                       day_count="act_365", moratorium_months=30, moratorium_interest="capitalize",
                                       repayment_start_date=add_months(ed_start, 31), emi_due_day=15)
        edu.disbursements = [
            LoanDisbursement(disbursement_date=ed_start, amount=Decimal("700000"), reference="SEM-1"),
            LoanDisbursement(disbursement_date=add_months(ed_start, 6), amount=Decimal("550000"), reference="SEM-2"),
            LoanDisbursement(disbursement_date=add_months(ed_start, 12), amount=Decimal("550000"), reference="SEM-3"),
        ]
        db.add(edu)
        db.flush()
        _pay_plan(db, edu, user, add_months(today, -1))
        edu.charges = [LoanCharge(charge_date=add_months(today, -1) + timedelta(days=3), kind="late_fee",
                                  amount=Decimal("590"), notes="EMI bounce")]
        recalculate(db, edu)

        # 3. Car loan: fully repaid.
        car_start = add_months(today, -40).replace(day=10)
        car = Loan(user_id=user.id, name="Car loan", category="vehicle", lender_name="Metro Auto Finance",
                   original_principal=Decimal("650000"))
        car.config = LoanConfiguration(annual_rate=Decimal("10.5"), tenure_months=36,
                                       repayment_start_date=add_months(car_start, 1), accrual_basis="monthly")
        car.disbursements = [LoanDisbursement(disbursement_date=car_start, amount=Decimal("650000"))]
        db.add(car)
        db.flush()
        _pay_plan(db, car, user, today)

        # 4. Personal loan imported mid-way with an opening balance, bank-verified entries.
        opening = add_months(today, -5).replace(day=1)
        pl = Loan(user_id=user.id, name="Personal loan", category="personal", lender_name="Northwind Bank",
                  original_principal=Decimal("300000"), notes="Imported from statement; earlier history not available.")
        pl.config = LoanConfiguration(annual_rate=Decimal("13.5"), tenure_months=48, emi_amount=Decimal("8123.00"),
                                      repayment_start_date=add_months(opening, -14), accrual_basis="monthly",
                                      opening_balance_date=opening, opening_principal=Decimal("218430.55"),
                                      opening_unpaid_interest=Decimal("0"), opening_principal_repaid=Decimal("81569.45"),
                                      opening_interest_paid=Decimal("32141.20"))
        db.add(pl)
        db.flush()
        bal = Decimal("218430.55")
        for k in range(1, 13):
            d = add_months(opening, k).replace(day=pl.config.repayment_start_date.day)
            if d > today:
                break
            interest = (bal * Decimal("13.5") / 1200).quantize(Decimal("0.01"))
            principal = Decimal("8123.00") - interest
            bal -= principal
            pl.transactions.append(RepaymentTransaction(
                user_id=user.id, seq=k, txn_date=d, txn_type="emi", amount=Decimal("8123.00"), allocation_mode="manual",
                verification="verified", manual_principal=principal, manual_interest=interest, manual_fees=Decimal("0"),
                payment_method="auto_debit", reference=f"STMT-{d:%b}".upper()))
        recalculate(db, pl)
        db.commit()
        print(f"Demo user created: {email} / {password}")


def create_user(login: str, display_name: str, allow_weak: bool) -> None:
    import getpass
    import os

    from .schemas import _strong_password

    login = login.strip().lower()
    if not login or len(login) > 254:
        raise SystemExit("login must be 1-254 characters")
    password = os.environ.get("LL_NEW_PASSWORD") or getpass.getpass("Password: ")
    if not password:
        raise SystemExit("empty password")
    if not allow_weak:
        try:
            _strong_password(password)
            if len(password) < 10:
                raise ValueError("use at least 10 characters")
        except ValueError as e:
            raise SystemExit(f"password rejected: {e} (or pass --allow-weak-password)") from None
    with SessionLocal() as db:
        if db.scalar(select(User).where(User.email == login)):
            raise SystemExit(f"{login} already exists")
        user = User(email=login, password_hash=hash_password(password), display_name=display_name or login)
        user.preferences = UserPreferences()
        db.add(user)
        db.commit()
    print(f"Created user '{login}'. Sign in with it in the Email or username field.")


def recalc_all() -> None:
    with SessionLocal() as db:
        loans = list(db.scalars(select(Loan)).unique())
        for loan in loans:
            recalculate(db, loan)
        db.commit()
        print(f"Recalculated {len(loans)} loans.")


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    s = sub.add_parser("seed-demo")
    s.add_argument("--email", default="demo@loanledger.app")
    s.add_argument("--password", default="Demo-pass-2024")
    c = sub.add_parser("create-user")
    c.add_argument("--login", required=True, help="email or username (stored lower-case)")
    c.add_argument("--display-name", default="")
    c.add_argument("--allow-weak-password", action="store_true")
    sub.add_parser("recalc-all")
    a = p.parse_args()
    if a.cmd == "seed-demo":
        seed_demo(a.email, a.password)
    elif a.cmd == "create-user":
        create_user(a.login, a.display_name, a.allow_weak_password)
    else:
        recalc_all()


if __name__ == "__main__":
    main()
