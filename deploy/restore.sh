#!/usr/bin/env bash
# Bring a backup back. Everything newer than the backup is lost.
#
#   deploy/restore.sh backups/charbarg-20260101-120000.db.gz
#
# The site stops for a moment and starts again. What is in the database
# now is saved as a new backup first, so you can go back.
#
# It also works on a new machine with an empty volume: put .env in
# place, then run this.

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

file="${1:-}"
[ -n "$file" ] || die "Say which backup: deploy/restore.sh backups/<file>"
[ -f "$file" ] || die "There is no such file: $file"
gzip -t "$file" || die "This file is broken: $file"

kind="$DATABASE"
case "$kind:$file" in
  sqlite:*.db.gz | postgres:*.sql.gz) ;;
  sqlite:*) die "The site uses SQLite. Its backups end in .db.gz." ;;
  postgres:*) die "The site uses PostgreSQL. Its backups end in .sql.gz." ;;
  *) die "This site uses a PostgreSQL of your own. Restore it with its own tools (psql)." ;;
esac

# Check that a file is a whole database of Charbarg.
sqlite_check='
const { DatabaseSync } = require("node:sqlite");
let result;
try {
  const db = new DatabaseSync(process.argv[1], { readOnly: true });
  result = db.prepare("PRAGMA integrity_check").get().integrity_check;
  const users = db
    .prepare("select count(*) as n from sqlite_master where name = ?")
    .get("users").n;
  if (result === "ok" && users === 0) result = "it has no accounts table";
  db.close();
} catch (error) {
  result = error.message;
}
if (result !== "ok") {
  console.error("This backup is not a good database: " + result);
  process.exit(1);
}
'

if [ "$kind" = sqlite ]; then
  # Put the backup beside the database and check it. The site still
  # runs, so a bad file changes nothing.
  gunzip -c "$file" | in_app sh -c "cat > $SQLITE_FILE.restore"
  if ! in_app node -e "$sqlite_check" "$SQLITE_FILE.restore"; then
    in_app rm -f "$SQLITE_FILE.restore"
    die "Nothing changed."
  fi
  if in_app test -f "$SQLITE_FILE"; then
    echo "Saving what is there now..."
    deploy/backup.sh
  fi
  echo "Stopping the site..."
  docker compose stop app
  # The files -wal and -shm belong to the old database. With the new
  # one they would break it.
  in_app sh -c "
    rm -f $SQLITE_FILE-wal $SQLITE_FILE-shm &&
    mv $SQLITE_FILE.restore $SQLITE_FILE
  "
else
  docker compose up -d --wait postgres
  tables="$(docker compose exec -T postgres psql -U charbarg -d charbarg -Atc \
    "select count(*) from pg_tables where schemaname = 'public'")"
  if [ "$tables" != 0 ]; then
    echo "Saving what is there now..."
    deploy/backup.sh
  fi
  echo "Stopping the site..."
  docker compose stop app
  # All or nothing: if one line fails, the database stays as it was.
  if ! gunzip -c "$file" | docker compose exec -T postgres \
    psql -U charbarg -d charbarg -q -v ON_ERROR_STOP=1 --single-transaction >/dev/null; then
    docker compose up -d --wait
    die "This backup could not be read. Nothing changed. The site runs as before."
  fi
fi

echo "Starting the site..."
docker compose up -d --wait
echo "Restored $file"
