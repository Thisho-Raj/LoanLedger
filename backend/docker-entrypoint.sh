#!/bin/sh
set -e
# Apply migrations before serving. Safe to run on every start.
alembic upgrade head
if [ "${LL_SEED_DEMO:-false}" = "true" ]; then
  python -m app.cli seed-demo || true
fi
exec "$@"
