import os
import uuid

import pytest

os.environ.setdefault(
    "LL_DATABASE_URL",
    os.environ.get("TEST_DATABASE_URL", "postgresql+psycopg://loanledger:loanledger@localhost:55432/loanledger_test"),
)
os.environ["LL_ENVIRONMENT"] = "test"
os.environ["LL_RATE_LIMIT_AUTH_PER_MINUTE"] = "1000"


def _needs_db(item) -> bool:
    return "tests/api" in str(item.fspath).replace("\\", "/")


@pytest.fixture(scope="session")
def migrated():
    from alembic import command
    from alembic.config import Config

    here = os.path.dirname(os.path.dirname(__file__))
    cfg = Config(os.path.join(here, "alembic.ini"))
    cfg.set_main_option("script_location", os.path.join(here, "alembic"))
    command.downgrade(cfg, "base")
    command.upgrade(cfg, "head")
    yield


@pytest.fixture
def client(migrated):
    from fastapi.testclient import TestClient
    from sqlalchemy import text

    from app.db import engine
    from app.main import app
    from app.ratelimit import limiter

    with engine.begin() as c:
        c.execute(text("TRUNCATE users, audit_logs RESTART IDENTITY CASCADE"))
    limiter.reset()
    with TestClient(app) as tc:
        yield ApiClient(tc)


class ApiClient:
    """TestClient wrapper that echoes the CSRF cookie like the SPA does."""

    def __init__(self, tc):
        self.tc = tc

    def _headers(self, extra=None):
        h = {"X-CSRF-Token": self.tc.cookies.get("ll_csrf", "")}
        h.update(extra or {})
        return h

    def get(self, url, **kw):
        return self.tc.get("/api/v1" + url, **kw)

    def post(self, url, json=None, headers=None, **kw):
        return self.tc.post("/api/v1" + url, json=json, headers=self._headers(headers), **kw)

    def put(self, url, json=None, headers=None, **kw):
        return self.tc.put("/api/v1" + url, json=json, headers=self._headers(headers), **kw)

    def delete(self, url, headers=None, **kw):
        return self.tc.delete("/api/v1" + url, headers=self._headers(headers), **kw)

    def register(self, email=None, password="Secure-pass-123"):
        email = email or f"user-{uuid.uuid4().hex[:8]}@example.com"
        r = self.post("/auth/register", {"email": email, "password": password, "display_name": "Test"})
        assert r.status_code == 201, r.text
        return email
