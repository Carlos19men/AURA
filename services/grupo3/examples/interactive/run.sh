#!/usr/bin/env bash
# Run from any directory. Only the private socket and database created here are used.
set -euo pipefail
cd "$(dirname "$0")/../.."
export PATH="/opt/homebrew/opt/node@24/bin:/usr/local/opt/node@24/bin:$PATH"
if ! node -e 'const [major, minor] = process.versions.node.split(".").map(Number); process.exit(major === 24 && minor >= 15 ? 0 : 1)'; then
  echo 'Please install Node.js 24.15 or later in the 24.x series.' >&2
  exit 1
fi
for bin in "${PG_BIN:-}" "$(pg_config --bindir 2>/dev/null || true)" /Library/PostgreSQL/*/bin /opt/homebrew/opt/postgresql@*/bin; do
  if [[ -x "$bin/initdb" && -x "$bin/pg_ctl" && -x "$bin/createdb" ]]; then
    export PATH="$bin:$PATH"
    break
  fi
done
for tool in initdb pg_ctl createdb; do
  command -v "$tool" > /dev/null || { echo 'Set PG_BIN to the PostgreSQL bin directory.' >&2; exit 1; }
done
unset PGSERVICE PGSERVICEFILE PGHOSTADDR PGOPTIONS PGPASSWORD PGDATABASE
umask 077
export PGUSER=aura_demo PGPORT=5432
PGHOST="$(mktemp -d /tmp/aura-g3.XXXXXXXX)"
export PGHOST PGDATA="$PGHOST/data"
cleanup() {
  if [[ -e "$PGDATA/postmaster.pid" ]]; then
    pg_ctl -D "$PGDATA" stop -m fast -w || return 1
  fi
  rm -rf -- "$PGHOST"
}
trap cleanup EXIT
trap 'exit 130' INT TERM HUP
initdb -D "$PGDATA" -U "$PGUSER" --auth-local=trust --auth-host=reject --no-locale -E UTF8 > /dev/null
pg_ctl -D "$PGDATA" -l "$PGHOST/postgres.log" -o "-h '' -k $PGHOST -p $PGPORT" start -w -s
createdb -h "$PGHOST" aura_g3_demo
export DATABASE_URL="postgresql://$PGUSER@localhost:$PGPORT/aura_g3_demo?host=$PGHOST&schema=grupo3"
npm run build --silent
npm run db:migrate --silent
if [[ "${1:-}" == --aura-test ]]; then
  aura="$(cd "${2:?Pass a trusted, compiled AURA checkout}" && pwd -P)"
  check="$PWD/examples/interactive/aura-check.mjs"
  [[ ! -e "$aura/.env" && ! -e "$aura/apps/chat-api/.env" ]] || { echo 'Use an isolated checkout without .env.' >&2; exit 1; }
  createdb -h "$PGHOST" aura_chat_demo
  chat="postgresql://$PGUSER@localhost:$PGPORT/aura_chat_demo?host=$PGHOST&schema=public"
  cd "$aura"
  env -i PATH="$PATH" HOME="$PGHOST" CHAT_DATABASE_URL="$chat" npm run prisma:migrate:deploy -w chat-api --silent
  cd "$PGHOST"
  env -i PATH="$PATH" HOME="$PGHOST" NODE_ENV=test CHAT_DATABASE_URL="$chat" DATABASE_URL="$DATABASE_URL" \
    AURA_BUILD="$aura" node --test "$check"
elif [[ "${1:-}" == --test ]]; then
  node --test examples/interactive/check.mjs
else
  node examples/interactive/server.mjs
fi
