#!/usr/bin/env bash
# Back up the database into the folder backups/. The site may run.
#
#   deploy/backup.sh
#
# SQLite gives backups/charbarg-<date>-<time>.db.gz, PostgreSQL gives
# backups/charbarg-<date>-<time>.sql.gz. Bring one back with
# deploy/restore.sh. Copy the files to another machine now and then.

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

# A backup has the email addresses of everyone. Only you may read it.
umask 077
mkdir -p backups
name="backups/charbarg-$(date +%Y%m%d-%H%M%S)"

# SQLite writes a copy of the database as it is at one moment, also
# while people play. Copying the file itself is not safe then.
sqlite_copy='
const { DatabaseSync } = require("node:sqlite");
const fs = require("node:fs");
const [from, copy] = process.argv.slice(1);
if (!fs.existsSync(from)) {
  console.error("There is no database yet: " + from);
  process.exit(1);
}
fs.rmSync(copy, { force: true });
const db = new DatabaseSync(from, { readOnly: true });
db.exec("VACUUM INTO \x27" + copy + "\x27");
db.close();
const check = new DatabaseSync(copy, { readOnly: true });
const result = check.prepare("PRAGMA integrity_check").get().integrity_check;
check.close();
if (result !== "ok") {
  console.error("The copy is broken: " + result);
  process.exit(1);
}
fs.createReadStream(copy)
  .on("close", () => fs.rmSync(copy))
  .pipe(process.stdout);
'

# A backup that stopped halfway is not kept.
file=""
trap '[ -z "$file" ] || rm -f "$file.part"' EXIT

case "$DATABASE" in
  sqlite)
    file="$name.db.gz"
    # The copy is made beside the database, on the volume. The /tmp of
    # the container is small and is in memory.
    in_app node -e "$sqlite_copy" "$SQLITE_FILE" "$SQLITE_FILE.backup" |
      gzip >"$file.part"
    ;;
  postgres)
    file="$name.sql.gz"
    docker compose exec -T postgres \
      pg_dump -U charbarg --clean --if-exists charbarg |
      gzip >"$file.part"
    ;;
  *)
    die "This site uses a PostgreSQL of your own. Back it up with its own tools (pg_dump)."
    ;;
esac

mv "$file.part" "$file"
echo "Saved $file"
