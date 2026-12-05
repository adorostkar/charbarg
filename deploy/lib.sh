# shellcheck shell=bash
# The scripts that load this file use what it sets.
# shellcheck disable=SC2034

# Shared by the scripts in this folder. Not run on its own.

set -euo pipefail

# Work in the folder of the repo, where docker-compose.yml and .env are.
cd "$(dirname "${BASH_SOURCE[0]}")/.."

# The SQLite database inside the container.
SQLITE_FILE=/data/charbarg.db

die() {
  echo "$*" >&2
  exit 1
}

[ -f .env ] || die "There is no .env file here. Make it first: cp .env.example .env"

# Two COMPOSE_FILE lines do not add up: only the last one counts.
[ "$(grep -c '^COMPOSE_FILE=' .env)" -le 1 ] ||
  die "The file .env has more than one COMPOSE_FILE line, and only the last one counts. Keep one line that names all the files you want. See .env.example."

# Which database the site uses: sqlite, postgres (the one that comes with
# Charbarg) or other (a PostgreSQL of your own).
config="$(docker compose config)" ||
  die "Docker Compose cannot read its files. The line above says why."
if ! grep -Eq 'DATABASE_URL: "?postgres' <<<"$config"; then
  DATABASE=sqlite
elif grep -qx postgres <<<"$(docker compose config --services)"; then
  DATABASE=postgres
else
  DATABASE=other
fi
unset config

# Run a command in the container of the site. If the site is stopped,
# use a container that lives only for this command.
in_app() {
  if [ -n "$(docker compose ps -q --status running app)" ]; then
    docker compose exec -T app "$@"
  else
    docker compose run --rm --no-deps -T app "$@"
  fi
}
