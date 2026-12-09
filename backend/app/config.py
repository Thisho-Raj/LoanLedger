from functools import lru_cache

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_prefix="LL_", extra="ignore")

    environment: str = Field("development", description="development | production | test")
    database_url: str = "postgresql+psycopg://loanledger:loanledger@localhost:55432/loanledger"
    secret_key: str = Field("dev-insecure-change-me", min_length=16)

    session_ttl_hours: int = 24 * 7
    session_idle_hours: int = 24
    cookie_secure: bool = False  # True in production (HTTPS)
    cookie_domain: str | None = None

    cors_origins: list[str] = ["http://localhost:5173"]

    rate_limit_auth_per_minute: int = 10
    rate_limit_api_per_minute: int = 300

    login_max_failures: int = 5
    login_lockout_minutes: int = 15

    reminder_interval_minutes: int = 60
    max_import_bytes: int = 20 * 1024 * 1024

    @field_validator("database_url")
    @classmethod
    def _driver(cls, v: str) -> str:
        for prefix in ("postgres://", "postgresql://"):
            if v.startswith(prefix):
                return "postgresql+psycopg://" + v[len(prefix):]
        return v

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


@lru_cache
def get_settings() -> Settings:
    s = Settings()
    if s.is_production and (s.secret_key.startswith("dev-") or not s.cookie_secure):
        raise RuntimeError("Production requires LL_SECRET_KEY and LL_COOKIE_SECURE=true")
    return s
