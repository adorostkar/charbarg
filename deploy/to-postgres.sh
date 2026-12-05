#!/usr/bin/env bash
# Move the data of the site from SQLite to PostgreSQL.
#
# First turn PostgreSQL on in .env:
#
#   COMPOSE_FILE=docker-compose.yml:docker-compose.postgres.yml
#   POSTGRES_PASSWORD=<letters and digits>
#
# With voice too, COMPOSE_FILE names all three files in one line. See
# .env.example.
#
# Then run:   deploy/to-postgres.sh
#
# The site is away while the data is copied. The SQLite file is not
# changed and stays on its volume. To go back, turn the two lines off
# again and run: docker compose up -d --remove-orphans

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

[ "$DATABASE" = postgres ] ||
  die "PostgreSQL is not on yet. Set COMPOSE_FILE and POSTGRES_PASSWORD in .env first. See the top of this file."

echo "Stopping the site..."
docker compose stop app

echo "Starting PostgreSQL..."
docker compose up -d --wait postgres

echo "Copying the data..."
# The address of PostgreSQL is known inside the container.
in_app sh -c "node src/cli.ts copy-db --from sqlite:$SQLITE_FILE --to \"\$DATABASE_URL\"" ||
  die "Nothing was moved. The site is stopped. Fix the problem and run this again, or go back to SQLite: turn the two lines off in .env and run: docker compose up -d --remove-orphans"

echo "Starting the site on PostgreSQL..."
docker compose up -d --wait
echo "Done. The site runs on PostgreSQL now."
