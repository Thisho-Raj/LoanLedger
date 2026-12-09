import json
from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Request, Response, UploadFile
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from .. import schemas as S
from ..config import get_settings
from ..db import get_db
from ..models import User, UserPreferences
from ..security import clear_cookies, current_user, verify_password
from ..services import audit
from ..services.backup import export_user, restore_user
from .common import out

router = APIRouter(tags=["account"])


@router.get("/preferences", response_model=S.PreferencesIO)
def get_preferences(user: User = Depends(current_user), db: Session = Depends(get_db)):
    prefs = db.get(UserPreferences, user.id)
    if prefs is None:
        prefs = UserPreferences(user_id=user.id)
        db.add(prefs)
        db.commit()
    return prefs


@router.put("/preferences", response_model=S.PreferencesIO)
def put_preferences(body: S.PreferencesIO, user: User = Depends(current_user), db: Session = Depends(get_db)):
    prefs = db.get(UserPreferences, user.id) or UserPreferences(user_id=user.id)
    for k, v in body.model_dump().items():
        setattr(prefs, k, v)
    db.add(prefs)
    db.commit()
    return prefs


class ProfileIn(BaseModel):
    display_name: str = Field(max_length=100)


@router.put("/account/profile", response_model=S.UserOut)
def put_profile(body: ProfileIn, user: User = Depends(current_user), db: Session = Depends(get_db)):
    user.display_name = body.display_name.strip()
    db.commit()
    return user


@router.get("/account/export")
def export_data(user: User = Depends(current_user), db: Session = Depends(get_db)):
    data = export_user(db, user)
    audit.record(db, user.id, "account", user.id, "export")
    db.commit()
    return Response(json.dumps(data, indent=1), media_type="application/json", headers={
        "Content-Disposition": f'attachment; filename="loanledger-backup-{date.today().isoformat()}.json"'})


@router.post("/account/import")
async def import_data(file: UploadFile, request: Request, user: User = Depends(current_user),
                      db: Session = Depends(get_db)):
    """Replaces every loan with the backup's contents. The UI confirms first."""
    if request.headers.get("X-Confirm-Replace") != "yes":
        raise HTTPException(428, "Restoring replaces all existing loans. Confirm with X-Confirm-Replace: yes")
    raw = await file.read(get_settings().max_import_bytes + 1)
    if len(raw) > get_settings().max_import_bytes:
        raise HTTPException(413, "Backup file is too large")
    try:
        payload = json.loads(raw)
    except (json.JSONDecodeError, UnicodeDecodeError):
        raise HTTPException(422, "That file is not valid JSON") from None
    if not isinstance(payload, dict):
        raise HTTPException(422, "That file is not a LoanLedger backup")
    count = restore_user(db, user, payload)
    audit.record(db, user.id, "account", user.id, "import", after={"loans": count})
    db.commit()
    return out({"restored_loans": count})


class DeleteAccountIn(BaseModel):
    password: str = Field(min_length=1, max_length=256)
    confirm: str = Field(pattern="^DELETE$")


@router.post("/account/delete", status_code=204)
def delete_account(body: DeleteAccountIn, response: Response, user: User = Depends(current_user),
                   db: Session = Depends(get_db)):
    if not verify_password(user.password_hash, body.password):
        raise HTTPException(400, "Password is incorrect")
    db.delete(user)  # cascades to every loan, ledger row, session, reminder and audit entry
    db.commit()
    clear_cookies(response)
    response.status_code = 204
    return response
