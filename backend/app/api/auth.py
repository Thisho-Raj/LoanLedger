from datetime import datetime, timedelta, timezone

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .. import schemas as S
from ..config import get_settings
from ..db import get_db
from ..models import User, UserPreferences, UserSession
from ..security import (
    clear_cookies,
    create_session,
    current_session,
    current_user,
    end_all_sessions,
    end_session,
    hash_password,
    needs_rehash,
    verify_password,
)
from ..services import audit

router = APIRouter(prefix="/auth", tags=["auth"])
GENERIC_LOGIN_ERROR = "Email or password is incorrect"


def _norm(email: str) -> str:
    return email.strip().lower()


@router.post("/register", response_model=S.MeOut, status_code=201)
def register(body: S.RegisterIn, request: Request, response: Response, db: Session = Depends(get_db)):
    email = _norm(body.email)
    if db.scalar(select(func.count()).select_from(User).where(User.email == email)):
        raise HTTPException(409, "An account with this email already exists")
    user = User(email=email, password_hash=hash_password(body.password), display_name=body.display_name.strip())
    user.preferences = UserPreferences()
    db.add(user)
    try:
        db.flush()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "An account with this email already exists") from None
    sess = create_session(db, user, response, request.headers.get("user-agent"))
    audit.record(db, user.id, "user", user.id, "register")
    db.commit()
    return S.MeOut(user=S.UserOut.model_validate(user), csrf_token=sess.csrf_token)


@router.post("/login", response_model=S.MeOut)
def login(body: S.LoginIn, request: Request, response: Response, db: Session = Depends(get_db)):
    s = get_settings()
    user = db.scalar(select(User).where(User.email == _norm(body.email)))
    now = datetime.now(timezone.utc)
    if user and user.locked_until and user.locked_until > now:
        verify_password(None, body.password)  # equalise timing
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, "Too many failed attempts. Try again later.")
    if not verify_password(user.password_hash if user else None, body.password) or user is None:
        if user is not None:
            user.failed_login_count += 1
            if user.failed_login_count >= s.login_max_failures:
                user.locked_until = now + timedelta(minutes=s.login_lockout_minutes)
                user.failed_login_count = 0
            db.commit()
        raise HTTPException(401, GENERIC_LOGIN_ERROR)
    if needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)
    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    end_session(db, request)  # rotate: never reuse a pre-login session
    sess = create_session(db, user, response, request.headers.get("user-agent"))
    audit.record(db, user.id, "user", user.id, "login")
    db.commit()
    return S.MeOut(user=S.UserOut.model_validate(user), csrf_token=sess.csrf_token)


@router.post("/logout", status_code=204)
def logout(request: Request, response: Response, _: UserSession = Depends(current_session),
           db: Session = Depends(get_db)):
    end_session(db, request)
    db.commit()
    clear_cookies(response)
    response.status_code = 204
    return response


@router.get("/me", response_model=S.MeOut)
def me(sess: UserSession = Depends(current_session), user: User = Depends(current_user)):
    return S.MeOut(user=S.UserOut.model_validate(user), csrf_token=sess.csrf_token)


@router.post("/change-password", status_code=204)
def change_password(body: S.ChangePasswordIn, request: Request, user: User = Depends(current_user),
                    db: Session = Depends(get_db)):
    if not verify_password(user.password_hash, body.current_password):
        raise HTTPException(400, "Current password is incorrect")
    user.password_hash = hash_password(body.new_password)
    end_all_sessions(db, user.id, keep=request.state.session)
    audit.record(db, user.id, "user", user.id, "change_password")
    db.commit()
    return Response(status_code=204)
