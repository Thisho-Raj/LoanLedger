# 3. Architecture

```
┌──────────────────────────┐        ┌───────────────────────────────────────────┐
│ React SPA (Vite build)   │  HTTPS │ FastAPI  (/api/v1)                        │
│  - TanStack Query cache  │ ─────► │  routers ─► services ─► engine (pure)     │
│  - RHF + Zod forms       │ cookie │     │           │                         │
│  - Recharts              │ +CSRF  │     ▼           ▼                         │
│ served by nginx          │        │  SQLAlchemy models ──► PostgreSQL         │
└──────────────────────────┘        └───────────────────────────────────────────┘
```

## Layers (backend)

| Layer | Path | Responsibility |
|---|---|---|
| Engine | `app/engine/` | Pure functions over `Decimal`. No I/O, no ORM. Accrual, allocation, replay, projection, simulation, calculators. |
| Models | `app/models.py` | SQLAlchemy 2.0 declarative tables. |
| Schemas | `app/schemas/` | Pydantic request/response contracts; money is serialised as strings. |
| Services | `app/services/` | Build engine inputs from rows (`loan_service.build_terms`), run replays, cache derived columns, aggregate dashboards, generate reports and notifications. |
| API | `app/api/` | HTTP concerns only: auth dependency, validation, status codes. |
| Security | `app/security.py`, `app/ratelimit.py` | Argon2id, server-side sessions, CSRF double-submit bound to session, rate limiting, security headers. |

### Source of truth & recalculation

Ledger tables (`loan_disbursements`, `repayment_transactions`,
`interest_rate_changes`, `loan_charges`) plus the loan configuration fully
determine every balance. After any ledger write, `loan_service.recalculate(loan)`
runs inside the same DB transaction:

1. Replay all active events chronologically (engine).
2. Write cached derived columns on each transaction (principal before/after,
   unpaid interest after, auto-allocated components).
3. Rebuild `interest_accrual_records` for that loan.
4. Update `loans.status` (active ↔ closed).

Cached columns are a convenience for listing/filtering; they can be dropped and
regenerated at any time (`python -m app.cli recalc-all`).

### Concurrency & duplicates

- Each create request carries an `Idempotency-Key` header (the UI generates one per
  form open). `UNIQUE(user_id, idempotency_key)` prevents double submission; a
  repeat returns the original row with `200`.
- Writes for a loan take `SELECT … FOR UPDATE` on the loan row, so concurrent edits
  replay serially.

### Frontend

- `src/lib/api.ts` — fetch wrapper (credentials, CSRF header, error mapping).
- `src/lib/format.ts` — currency/number formatting (Indian grouping by default).
- `src/components/ui/*` — shadcn/ui primitives (Radix-based).
- `src/features/*` — pages per domain (loans, transactions, calculator, …).
- Server state lives in TanStack Query; mutations invalidate loan-scoped keys so
  every view reflects the recalculated ledger.

### Deployment

`docker-compose.yml` runs `db` (Postgres 17), `api` (uvicorn, runs Alembic on
start) and `web` (nginx serving the SPA and proxying `/api` to `api`). The SPA and
API share an origin, so cookies are first-party and CORS is unnecessary in
production.
