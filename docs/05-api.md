# 5. API Contracts

Base path `/api/v1`. Interactive OpenAPI docs: `/api/docs` (Swagger) and
`/api/redoc`; the machine-readable spec is `/api/openapi.json`.

## Conventions

- **Money** is a decimal string (`"18450.75"`), never a float. Rates are strings too.
- **Dates** are `YYYY-MM-DD`; timestamps are ISO-8601 UTC.
- **Auth**: an HttpOnly `ll_session` cookie. Every `POST/PUT/DELETE` must send the
  `X-CSRF-Token` header equal to the `ll_csrf` cookie (also returned by `/auth/me`).
- **Errors**: `{"detail": "...", "errors": [{"field": "amount", "message": "..."}]}`;
  `401` unauthenticated, `403` CSRF, `404` not found **or not yours**, `409`
  conflict (duplicate, stale version), `422` validation, `428` confirmation required,
  `429` rate limited (`Retry-After`).
- **Idempotency**: `POST /transactions` accepts `Idempotency-Key`; a repeat returns
  the original row with `200`.

## Endpoints

### Auth
| Method | Path | Body → Response |
|---|---|---|
| POST | `/auth/register` | `{email, password, display_name?}` → `201 {user, csrf_token}` + cookies |
| POST | `/auth/login` | `{email, password}` → `{user, csrf_token}` (5 failures → 15 min lockout) |
| POST | `/auth/logout` | → `204` |
| GET | `/auth/me` | → `{user, csrf_token}` |
| POST | `/auth/change-password` | `{current_password, new_password}` → `204`; other sessions ended |

### Loans
| Method | Path | Notes |
|---|---|---|
| GET | `/loans?include_archived=` | Loan cards with live metrics |
| POST | `/loans` | `LoanCreate` (`config`, `disbursements[]`, or an opening balance) → detail |
| GET / PUT / DELETE | `/loans/{id}` | Detail = fields + `config` + `metrics`; PUT replaces terms and recalculates |
| POST | `/loans/{id}/archive`, `/unarchive` | |
| GET | `/loans/{id}/ledger` | Replayed ledger rows + totals |
| GET | `/loans/{id}/schedule` | `history`, `projected`, `due` (instalment status), `plan`, `projection` |
| GET | `/loans/{id}/accruals` | Interest accrual segments |
| GET | `/loans/{id}/audit` | Audit entries for the loan and its children |
| GET / POST | `/loans/{id}/disbursements` | PUT / DELETE `/{item}` |
| GET / POST | `/loans/{id}/rates` | PUT / DELETE `/{item}`; `409` on duplicate date |
| GET / POST | `/loans/{id}/charges` | POST `/{item}/reverse` |
| POST | `/loans/{id}/simulate` | `SimulationIn` → baseline vs scenario. **Never writes.** |
| POST | `/loans/{id}/simulate/apply` | `{emi_amount?, tenure_months?, prepayment_policy?, confirm: true}` |

### Transactions
| Method | Path | Notes |
|---|---|---|
| GET | `/transactions` | `loan_id, txn_type, verification, status, date_from, date_to, q, sort, order, page, page_size` |
| POST | `/transactions/preview` | Same body as create; returns the split without saving |
| POST | `/transactions` | `409 {code:"possible_duplicate"}` unless `allow_duplicate: true` |
| GET / PUT | `/transactions/{id}` | PUT requires `expected_version` (optimistic concurrency) |
| POST | `/transactions/{id}/reverse` | `{reason}` |
| GET | `/transactions/{id}/history` | Audit trail with before/after |

`TransactionCreate`: `loan_id, txn_date (≤ today), txn_type, amount,
allocation_mode ("auto"|"manual"), principal_component, interest_component,
fees_component (manual: required, must sum to amount), reported_principal_after?,
payment_method, reference, notes`. Manual ⇒ `verification = "verified"`.

### Calculator (stateless)
`POST /calculator/emi`, `/tenure`, `/affordability`, `/interest`.

### Insights
| Method | Path | Notes |
|---|---|---|
| GET | `/dashboard` | Totals, upcoming/overdue, debt-free date, loan cards, series |
| GET | `/analytics` | `loan_id[]`, `date_from`, `date_to` → monthly/yearly/FY, balance, actual-vs-planned |
| GET | `/reports` | Report catalogue |
| GET | `/reports/{key}` | `format=json|csv|pdf`, `loan_id[]`, `txn_type`, `date_from`, `date_to`, `year_basis` |
| GET | `/notifications` | Regenerates (idempotent) then lists |
| POST | `/notifications/{id}/read`, `/notifications/read-all` | |

### Account
| Method | Path | Notes |
|---|---|---|
| GET / PUT | `/preferences` | Currency, locale, theme, reminders |
| PUT | `/account/profile` | `{display_name}` |
| GET | `/account/export` | Versioned JSON backup (download) |
| POST | `/account/import` | multipart `file`; header `X-Confirm-Replace: yes` (else `428`) |
| POST | `/account/delete` | `{password, confirm: "DELETE"}` |
