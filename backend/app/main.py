from __future__ import annotations

import asyncio
import logging
import os
import time
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse
from fastapi.staticfiles import StaticFiles
from sqlalchemy import text
from starlette.middleware.base import BaseHTTPMiddleware

from .api import account, auth, calculator, insights, loans, transactions
from .config import get_settings
from .db import SessionLocal, engine
from .ratelimit import RateLimitMiddleware
from .services.notifications import generate_all

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("loanledger")
settings = get_settings()


async def _reminder_loop() -> None:
    while True:
        await asyncio.sleep(settings.reminder_interval_minutes * 60)
        try:
            await asyncio.to_thread(generate_all, SessionLocal)
        except Exception:
            log.exception("reminder sweep failed")


@asynccontextmanager
async def lifespan(app: FastAPI):
    task = None
    if settings.environment != "test" and settings.reminder_interval_minutes > 0:
        task = asyncio.create_task(_reminder_loop())
    yield
    if task:
        task.cancel()


app = FastAPI(
    title="LoanLedger API",
    version="1.0.0",
    description="Personal loan & repayment ledger. Money is exchanged as decimal strings.",
    docs_url="/api/docs",
    redoc_url="/api/redoc",
    openapi_url="/api/openapi.json",
    lifespan=lifespan,
)


SPA_CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; "
    "font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
)


class SecurityHeaders(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        start = time.perf_counter()
        response = await call_next(request)
        response.headers.setdefault("X-Content-Type-Options", "nosniff")
        response.headers.setdefault("X-Frame-Options", "DENY")
        response.headers.setdefault("Referrer-Policy", "same-origin")
        if request.url.path.startswith("/api/") and not request.url.path.startswith(("/api/docs", "/api/redoc")):
            response.headers.setdefault("Cache-Control", "no-store")
            response.headers.setdefault("Content-Security-Policy", "default-src 'none'; frame-ancestors 'none'")
        elif not request.url.path.startswith("/api/"):
            response.headers.setdefault("Content-Security-Policy", SPA_CSP)
        # Method, path template and status only: never bodies, query strings or amounts.
        route = request.scope.get("route")
        log.info("%s %s %s %.0fms", request.method, getattr(route, "path", "-"), response.status_code,
                 (time.perf_counter() - start) * 1000)
        return response


app.add_middleware(SecurityHeaders)
app.add_middleware(RateLimitMiddleware)
if not settings.is_production and settings.cors_origins:
    app.add_middleware(CORSMiddleware, allow_origins=settings.cors_origins, allow_credentials=True,
                       allow_methods=["*"], allow_headers=["*"])


@app.exception_handler(RequestValidationError)
async def validation_handler(_: Request, exc: RequestValidationError):
    errors = []
    for e in exc.errors():
        loc = [str(x) for x in e.get("loc", ()) if x not in ("body", "query", "path")]
        msg = str(e.get("msg", "Invalid value")).removeprefix("Value error, ")
        errors.append({"field": ".".join(loc), "message": msg})
    first = errors[0] if errors else {"field": "", "message": "Invalid request"}
    detail = f"{first['field']}: {first['message']}" if first["field"] else first["message"]
    return JSONResponse({"detail": detail, "errors": errors}, status_code=422)


@app.exception_handler(Exception)
async def unhandled(_: Request, exc: Exception):
    log.exception("unhandled error: %s", type(exc).__name__)
    return JSONResponse({"detail": "Something went wrong on our side."}, status_code=500)


@app.get("/api/health", tags=["meta"])
def health():
    with engine.connect() as c:
        c.execute(text("select 1"))
    return {"status": "ok"}


for r in (auth.router, loans.router, transactions.router, calculator.router, insights.router, account.router):
    app.include_router(r, prefix="/api/v1")


# Single-service deployments (e.g. Render) serve the built SPA from the API itself,
# keeping cookies same-origin. Docker Compose uses nginx instead and leaves this unset.
STATIC_DIR = os.environ.get("LL_STATIC_DIR")
if STATIC_DIR and os.path.isdir(STATIC_DIR):
    _static_root = os.path.realpath(STATIC_DIR)
    app.mount("/assets", StaticFiles(directory=os.path.join(_static_root, "assets")), name="assets")

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def spa(path: str):
        if path.startswith("api/"):
            return JSONResponse({"detail": "Not Found"}, status_code=404)
        candidate = os.path.realpath(os.path.join(_static_root, path))
        if path and candidate.startswith(_static_root + os.sep) and os.path.isfile(candidate):
            return FileResponse(candidate)
        return FileResponse(os.path.join(_static_root, "index.html"), headers={"Cache-Control": "no-cache"})
