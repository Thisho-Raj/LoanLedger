# 2. Phased Implementation Plan

| Phase | Scope | Exit criteria |
|---|---|---|
| 0. Design | Docs 01–07 in this folder | Schema, API, and calculation rules agreed in writing. |
| 1. Engine | `backend/app/engine`: money, dates, interest accrual, EMI/tenure/principal solvers, ledger replay, projection, simulator, calculator | Pytest suite with independently derived reference values passes. |
| 2. Persistence | SQLAlchemy models, Alembic migration, session-based auth with Argon2id, CSRF, rate limiting | Migration applies on clean Postgres; auth tests pass. |
| 3. Ledger API | Loans, configuration, disbursements, rate history, charges, transactions (idempotent create, edit, reverse, audit), replay cache | API tests: isolation, replay after edit/reverse, duplicates rejected. |
| 4. Read models | Loan summary, schedule (actual + projected + due status), dashboard, analytics | API tests on known fixtures. |
| 5. Frontend core | Design system, auth, layout, loans, loan details tabs, transactions | Vitest unit tests; manual run. |
| 6. Planning tools | Simulator, calculator | Engine tests + UI. |
| 7. Reporting | Reports with CSV/PDF export, notifications, preferences | API tests on exports. |
| 8. Data ops | Export, restore, account deletion, demo data | Round-trip export→restore test. |
| 9. Delivery | Docker images, Compose (dev/prod), README, Playwright smoke test | `docker compose up` serves the app end to end. |

Phases 1–3 are the priority called out in the brief: the engine and the actual
repayment ledger come before analytics.
