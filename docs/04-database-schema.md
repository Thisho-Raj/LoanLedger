# 4. Database Schema

PostgreSQL 17. Migrations: `backend/alembic/versions/` (`0001_initial_schema.py`).
Money is `NUMERIC(18,2)`, rates `NUMERIC(9,4)`. Enumerations are `VARCHAR` with
`CHECK` constraints, so adding a value is a simple migration.

```
users ─┬─< sessions
       ├── user_preferences (1:1)
       ├─< loans ─┬── loan_configurations (1:1)
       │          ├─< loan_disbursements        ┐
       │          ├─< interest_rate_changes     │ ledger: source of truth
       │          ├─< loan_charges              │
       │          ├─< repayment_transactions    ┘
       │          └─< interest_accrual_records    derived (rebuilt on recalculation)
       ├─< reminders
       └─< audit_logs
```

All child rows cascade on delete; deleting a user removes everything they own.

## Ledger tables (source of truth)

| Table | Key columns | Notes |
|---|---|---|
| `loan_disbursements` | `disbursement_date`, `amount > 0`, `reference` | Future dates = planned tranches (projection only). |
| `interest_rate_changes` | `effective_date`, `annual_rate` | `UNIQUE(loan_id, effective_date)`. Future dates allowed. |
| `loan_charges` | `charge_date`, `kind`, `amount`, `capitalized`, `status` | Penalties/fees. `capitalized` adds to principal; otherwise payable. Reversible. |
| `repayment_transactions` | `txn_date`, `txn_type`, `amount`, `allocation_mode`, `verification`, `manual_*`, `reported_principal_after`, `status`, `version`, `idempotency_key`, `seq` | Payments plus `interest_capitalization`. `UNIQUE(user_id, idempotency_key)`. Reversal sets `status='reversed'` (row kept). |

### Derived columns (cache)

`repayment_transactions.principal_component, interest_component, fees_component,
excess_amount, principal_before, principal_after, unpaid_interest_after,
interest_adjustment, reconciliation_adjustment, warnings`, `loans.status`,
`loans.closed_on`, and the whole `interest_accrual_records` table are rewritten by
`services.loans.recalculate()` after every ledger write. `python -m app.cli
recalc-all` rebuilds them for every loan.

## Configuration

`loan_configurations` holds every term the engine needs: `annual_rate` (initial),
`rate_type`, `interest_method`, `accrual_basis`, `day_count`,
`compounding_frequency`, `repayment_method`, `repayment_frequency`,
`tenure_months`, `emi_amount` (lender's figure, optional), `repayment_start_date`,
`emi_due_day`, `moratorium_months`, `moratorium_interest`,
`capitalize_unpaid_interest`, `capitalization_frequency`,
`payment_allocation_order` (JSON array), `prepayment_policy`,
`rate_change_policy`, `grace_days`, `processing_fee`, `other_charges`, and the
optional opening balance (`opening_balance_date`, `opening_principal`,
`opening_unpaid_interest`, `opening_principal_repaid`, `opening_interest_paid`).

## Security & operations

| Table | Purpose |
|---|---|
| `users` | Email (unique, lower-cased), Argon2id `password_hash`, lockout counters. |
| `sessions` | SHA-256 of the session token (never the token), per-session CSRF token, absolute and idle expiry. |
| `user_preferences` | Currency, locale, theme, reminder settings. |
| `reminders` | In-app notifications; `UNIQUE(user_id, dedupe_key)` makes generation idempotent. |
| `audit_logs` | `entity_type`, `entity_id`, `action`, JSON `before`/`after` snapshots. Credentials are never snapshotted. |

## Indexes

`ix_txn_user_date (user_id, txn_date)`, `ix_txn_loan_date (loan_id, txn_date, seq)`,
`ix_audit_entity (entity_type, entity_id)`, plus foreign-key indexes on every
`loan_id` / `user_id`.
