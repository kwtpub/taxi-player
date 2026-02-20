#!/bin/sh
set -eu

if [ "${RUN_MIGRATIONS:-true}" = "true" ]; then
  echo "Applying Prisma migrations..."
  ./node_modules/.bin/prisma migrate deploy
fi

exec node dist/main
