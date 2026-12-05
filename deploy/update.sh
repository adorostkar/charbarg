#!/usr/bin/env bash
# Update the site to the newest version.
#
#   deploy/update.sh
#
# It saves a backup, gets the newest code, builds it and starts it. The
# site is away for a few seconds. The data stays. The database is
# brought up to date when the new version starts.

source "$(dirname "${BASH_SOURCE[0]}")/lib.sh"

# All of this is read before it runs, because "git pull" may change
# this very file.
main() {
  echo "Saving a backup..."
  deploy/backup.sh

  echo "Getting the newest version..."
  git pull --ff-only

  echo "Building..."
  docker compose build --pull

  echo "Starting..."
  docker compose up -d --wait ||
    die "The new version did not start. Look at the log: docker compose logs app"

  # Images of older versions take space. Only images of Charbarg go.
  docker image prune -f --filter label=org.opencontainers.image.title=charbarg >/dev/null

  echo "Charbarg is up to date."
}

main
