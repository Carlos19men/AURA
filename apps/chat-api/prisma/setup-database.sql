-- Idempotent setup for the AURA chat PostgreSQL role and database.
-- Run with psql passing the password via variable:
--   psql -U aura_platform -d aura_platform -v chat_password="..." -f apps/chat-api/prisma/setup-database.sql

\set ON_ERROR_STOP on

\if :{?chat_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'missing psql variable chat_password (-v chat_password=...)'; END $$;
\endif

SELECT format(
  'CREATE ROLE aura_chat LOGIN NOSUPERUSER NOCREATEROLE CREATEDB PASSWORD %L',
  :'chat_password'
)
WHERE NOT EXISTS (
  SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'aura_chat'
)\gexec

SELECT format(
  'ALTER ROLE aura_chat WITH LOGIN NOSUPERUSER NOCREATEROLE CREATEDB PASSWORD %L',
  :'chat_password'
)\gexec

SELECT 'CREATE DATABASE aura_chat OWNER aura_chat'
WHERE NOT EXISTS (
  SELECT 1 FROM pg_database WHERE datname = 'aura_chat'
)\gexec

REVOKE CONNECT ON DATABASE aura_chat FROM PUBLIC;
GRANT ALL PRIVILEGES ON DATABASE aura_chat TO aura_chat;
