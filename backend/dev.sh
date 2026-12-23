#!/bin/sh
set -eu

# Start only the services needed by the local Node process.
docker compose -p quantia-dev -f ../docker-compose.yml -f ../docker-compose.dev.yml \
  up -d --wait database ml

export PGHOST=127.0.0.1 PGPORT=18082 PGUSER=postgres PGDATABASE=quantia
export PGPASSWORD="${POSTGRES_PASSWORD:-demo-local}"
export ML_URL=http://127.0.0.1:18081
export API_HOST=127.0.0.1

# Deriv and other secrets from ../.env, if present.
if [ -f ../.env ]; then set -a; . ../.env; set +a; fi

exec tsx watch src/index.ts
