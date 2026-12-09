# LoanLedger

A private ledger for personal loans. Record what you borrowed and what you paid;
LoanLedger derives every balance from that history, splits each payment into
principal and interest, and projects the rest of the loan: closure date, remaining
interest, and what a prepayment would save.

It never moves money. It only keeps the record.

- **Ledger as source of truth**: balances are replayed from disbursements,
  payments, charges, capitalisations and rate changes, never typed in.
- **Verified vs estimated**: enter your bank statement's split and the line is
  stamped *Verified*; otherwise it's marked *Estimated*.
- **Any loan shape**: reducing balance, flat, simple, compound; daily or periodic
  accrual (ACT/365, ACT/ACT, ACT/360); fixed EMI, equal principal or custom
  instalments; monthly to weekly; moratoriums; floating rates; multiple
  disbursements; configurable payment allocation; imported loans from an
  opening balance.
- Dashboard, loan pages (overview, history, passbook schedule, rates,
  disbursements, simulator, settings), transactions, calculator, simulator,
  analytics, CSV/PDF reports, in-app reminders, export/restore, light and dark.

## Deploy free on Render

[![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/Thisho-Raj/LoanLedger)

The button reads [`render.yaml`](render.yaml) and creates a free web service
(the root `Dockerfile`: the API serving the built React app on one origin) plus a
free Postgres database. A secret key is generated for you, migrations run on
start, and the demo account is seeded (`LL_SEED_DEMO`; set it to `false` to skip).

Free-tier limits to know about:
- The web service sleeps after about 15 minutes idle; the first visit afterwards
  takes up to a minute to wake it.
- Render's free Postgres expires 30 days after creation. For a database that
  lasts, create a free one at [Neon](https://neon.tech) and paste its connection
  string into the service's `LL_DATABASE_URL` environment variable
  (`postgres://…` URLs are accepted as-is).

## Quick start (Docker)

```bash
cp .env.example .env
# edit .env: set POSTGRES_PASSWORD and LL_SECRET_KEY to long random values
# for a quick local trial over plain http you may set LL_SEED_DEMO=true
docker compose up -d --build
```

Open <http://localhost:8080>. With `LL_SEED_DEMO=true`, sign in as
`demo@loanledger.app` / `Demo-pass-2024` (four sample loans: a floating-rate
home loan with a prepayment, an education loan with tranches and moratorium
capitalisation, a closed car loan, and a personal loan imported from a statement
balance). The demo data is synthetic.

API docs: <http://localhost:8080/api/docs>.

The stack: `db` (PostgreSQL 17, volume `pgdata`), `api` (FastAPI; runs
`alembic upgrade head` on every start), `web` (nginx serving the SPA and proxying
`/api` on the same origin, with CSP and rate limits).

## Local development

Requirements: Python 3.12+, Node 22+, Docker (for Postgres).

```bash
# Database
docker run -d --name loanledger-devdb -e POSTGRES_USER=loanledger \
  -e POSTGRES_PASSWORD=loanledger -e POSTGRES_DB=loanledger -p 55432:5432 postgres:17-alpine

# API  (defaults in app/config.py point at that database)
cd backend
python -m venv .venv && . .venv/bin/activate
pip install -e ".[dev]"
alembic upgrade head
python -m app.cli seed-demo          # optional demo user
uvicorn app.main:app --reload --port 8000

# Web  (Vite proxies /api to :8000)
cd frontend
npm install
npm run dev                          # http://localhost:5173
```

Configuration is environment-based (`LL_` prefix, see `backend/app/config.py`):
`LL_DATABASE_URL`, `LL_SECRET_KEY`, `LL_ENVIRONMENT`, `LL_COOKIE_SECURE`,
`LL_SESSION_TTL_HOURS`, `LL_SESSION_IDLE_HOURS`, `LL_RATE_LIMIT_*`,
`LL_LOGIN_MAX_FAILURES`, `LL_REMINDER_INTERVAL_MINUTES`.

## Tests

```bash
# Backend: engine (pure) + API against Postgres (creates loanledger_test once)
docker exec loanledger-devdb psql -U loanledger -c "CREATE DATABASE loanledger_test"
cd backend && pytest                 # 95 tests

# Frontend unit/component
cd frontend && npm test              # Vitest, 22 tests

# End-to-end (needs a running stack)
npx playwright install chromium
npm run e2e                                    # against dev servers (:5173)
BASE_URL=http://localhost:8080 npm run e2e     # against docker compose
```

The engine tests check results against published reference values (₹10 L at 10 %
for 20 years → EMI ₹9,650.22; ₹1 L at 12 % for 1 year → ₹8,884.88), an
independent float amortisation, and hand-computed ledgers: leap years, partial
and over-payments, moratorium capitalisation, rate changes, and imported balances.

## Production deployment

1. Put the `web` service behind HTTPS (a reverse proxy or load balancer that
   terminates TLS and forwards to port 8080). Keep `LL_COOKIE_SECURE=true`.
2. Set `LL_ENVIRONMENT=production`; the API refuses to start with a development
   secret or insecure cookies.
3. Use strong values for `POSTGRES_PASSWORD` and `LL_SECRET_KEY`; keep `.env` out
   of version control.
4. Back up the `pgdata` volume (`pg_dump`). Each user can also download a JSON
   backup from **Settings → Your data** and restore it there.
5. The rate limiter is in-process per API container and backed by nginx limits.
   If you run several API replicas, rely on the proxy limits or add a shared store.

Upgrades: `docker compose up -d --build`. Migrations apply on start. After a change
to calculation rules, run `docker compose exec api python -m app.cli recalc-all`
to rebuild cached balances.

## Security

Argon2id password hashing; server-side sessions (only token hashes stored) in
HttpOnly SameSite=Lax cookies; per-session CSRF tokens; login lockout and rate
limiting; strict CSP, `X-Frame-Options: DENY`, `nosniff`; parameterised SQL via
SQLAlchemy; every query scoped to the signed-in user (other users' records
return 404); server-side validation with Pydantic; CSV exports neutralise
formula injection; request logs contain method, route and status only, never
amounts or bodies; audit log of every ledger change; account deletion removes all
data.

## Notes and limits

- Reminders are in-app only (the bell). No email or SMS is sent.
- The calculation rules, including edge cases, are documented in
  `docs/06-financial-assumptions.md`. Projections are estimates from today's
  terms; your lender's statement is authoritative, and you can enter its figures
  to reconcile.

## Project layout

```
backend/   FastAPI app: engine/ (pure Decimal calculations), services/, api/, models.py, alembic/
frontend/  React + TypeScript + Vite + Tailwind + shadcn/ui-style components + Recharts
docs/      Requirements, plan, architecture, schema, API, financial rules, design system
```
