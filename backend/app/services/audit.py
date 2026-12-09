from __future__ import annotations

import uuid
from datetime import date, datetime
from decimal import Decimal
from typing import Any

from sqlalchemy import inspect
from sqlalchemy.orm import Session

from ..models import AuditLog

_SKIP = {"password_hash", "token_hash", "csrf_token"}


def _plain(v: Any) -> Any:
    if isinstance(v, (Decimal, uuid.UUID)):
        return str(v)
    if isinstance(v, (date, datetime)):
        return v.isoformat()
    if isinstance(v, dict):
        return {k: _plain(x) for k, x in v.items()}
    if isinstance(v, (list, tuple)):
        return [_plain(x) for x in v]
    return v


def snapshot(obj: Any) -> dict:
    """Column values of an ORM object, JSON-safe."""
    mapper = inspect(obj).mapper
    return {c.key: _plain(getattr(obj, c.key)) for c in mapper.column_attrs if c.key not in _SKIP}


def record(db: Session, user_id: uuid.UUID, entity_type: str, entity_id: Any, action: str,
           before: dict | None = None, after: dict | None = None) -> None:
    db.add(AuditLog(
        user_id=user_id, entity_type=entity_type, entity_id=str(entity_id) if entity_id else None,
        action=action, before=_plain(before) if before else None, after=_plain(after) if after else None,
    ))
