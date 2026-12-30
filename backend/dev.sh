#!/bin/sh
set -eu

# Both local launch modes use the same dependencies. Leave external servers alone.
if [ -z "${PGHOST:-}${PGPORT:-}" ] && ! grep -Eq '^[[:space:]]*(export +)?(PGHOST|PGPORT)=' .env ../.env 2>/dev/null; then
  docker compose -p quantia-dev -f ../docker-compose.yml -f ../docker-compose.dev.yml \
    up -d --wait database ml
  export ANGELO_LOCAL_COMPOSE=1
fi

if [ "${1:-}" = start ]; then
  npm run build
  exec node dist/backend/src/index.js
fi

exec tsx watch src/index.ts
