from app.security import hash_password, verify_password


def test_argon2id_hashing():
    h = hash_password("Correct-horse-1")
    assert h.startswith("$argon2id$")
    assert verify_password(h, "Correct-horse-1")
    assert not verify_password(h, "wrong")
    assert not verify_password(None, "anything")


def test_register_login_logout(client):
    email = client.register()
    assert client.get("/auth/me").status_code == 200
    assert client.post("/auth/logout").status_code == 204
    assert client.get("/auth/me").status_code == 401
    r = client.post("/auth/login", {"email": email.upper(), "password": "Secure-pass-123"})
    assert r.status_code == 200
    assert client.get("/auth/me").json()["user"]["email"] == email


def test_session_cookie_flags(client):
    client.register()
    cookie = next(c for c in client.tc.cookies.jar if c.name == "ll_session")
    assert cookie.has_nonstandard_attr("HttpOnly")


def test_weak_password_and_duplicate_email(client):
    r = client.post("/auth/register", {"email": "a@example.com", "password": "alllowercase1"})
    assert r.status_code == 422
    client.register("dup@example.com")
    client.post("/auth/logout")
    r = client.post("/auth/register", {"email": "dup@example.com", "password": "Secure-pass-123"})
    assert r.status_code == 409


def test_wrong_password_generic_error_and_lockout(client):
    email = client.register()
    client.post("/auth/logout")
    for _ in range(5):
        r = client.post("/auth/login", {"email": email, "password": "Wrong-pass-123"})
        assert r.status_code == 401
        assert r.json()["detail"] == "Email or password is incorrect"
    r = client.post("/auth/login", {"email": email, "password": "Secure-pass-123"})
    assert r.status_code == 429  # locked out


def test_unknown_email_same_error(client):
    r = client.post("/auth/login", {"email": "nobody@example.com", "password": "Whatever-123"})
    assert r.status_code == 401
    assert r.json()["detail"] == "Email or password is incorrect"


def test_csrf_required_for_writes(client):
    client.register()
    r = client.tc.post("/api/v1/auth/logout")  # no header
    assert r.status_code == 403
    r = client.tc.post("/api/v1/auth/logout", headers={"X-CSRF-Token": "forged"})
    assert r.status_code == 403


def test_change_password(client):
    email = client.register()
    r = client.post("/auth/change-password", {"current_password": "nope", "new_password": "New-secure-456"})
    assert r.status_code == 400
    r = client.post("/auth/change-password", {"current_password": "Secure-pass-123", "new_password": "New-secure-456"})
    assert r.status_code == 204
    client.post("/auth/logout")
    assert client.post("/auth/login", {"email": email, "password": "New-secure-456"}).status_code == 200


def test_rate_limit(client, monkeypatch):
    from app.config import get_settings

    monkeypatch.setattr(get_settings(), "rate_limit_auth_per_minute", 3)
    codes = [client.post("/auth/login", {"email": "x@example.com", "password": "Abc-12345678"}).status_code
             for _ in range(5)]
    assert codes[:3] == [401, 401, 401]
    assert codes[3] == 429


def test_security_headers(client):
    r = client.get("/auth/me")
    assert r.headers["X-Content-Type-Options"] == "nosniff"
    assert r.headers["Cache-Control"] == "no-store"


def test_admin_created_username_can_sign_in(client, monkeypatch):
    """create-user may bypass the strength rule for one account; sign-up still enforces it."""
    from app import cli

    monkeypatch.setenv("LL_NEW_PASSWORD", "12345678")
    cli.create_user("Yamini", "Yamini", allow_weak=True)
    r = client.post("/auth/login", {"email": "yamini", "password": "12345678"})
    assert r.status_code == 200, r.text
    assert r.json()["user"]["email"] == "yamini"
    client.post("/auth/logout")
    assert client.post("/auth/login", {"email": "Yamini", "password": "wrong"}).status_code == 401
    # Public sign-up still rejects a non-email login and a weak password.
    assert client.post("/auth/register", {"email": "someone", "password": "Secure-pass-123"}).status_code == 422
    assert client.post("/auth/register", {"email": "x@example.com", "password": "12345678"}).status_code == 422


def test_create_user_enforces_rule_without_flag(client, monkeypatch):
    import pytest
    from app import cli

    monkeypatch.setenv("LL_NEW_PASSWORD", "12345678")
    with pytest.raises(SystemExit):
        cli.create_user("someone", "", allow_weak=False)
