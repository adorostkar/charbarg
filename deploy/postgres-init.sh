#!/bin/sh
# Runs inside the PostgreSQL container, once: when the database is
# first made. docker-compose.postgres.yml puts it in place.
#
# The site logs in as "charbarg". That is a normal user: it owns the
# database "charbarg" and can do nothing outside it.
#
# The superuser "postgres" gets no password. So nobody can log in as it
# over the network. It works only from inside this container:
#   docker compose exec postgres psql -U postgres

set -eu

psql -v ON_ERROR_STOP=1 -v password="$POSTGRES_PASSWORD" --username postgres --dbname postgres <<'SQL'
CREATE ROLE charbarg LOGIN PASSWORD :'password';
CREATE DATABASE charbarg OWNER charbarg;
ALTER ROLE postgres PASSWORD NULL;
SQL
