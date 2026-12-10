#!/usr/bin/env bash
# Runs as root before each turnout@<env> start (ExecStartPre=+ in turnout@.service). It makes the
# environment's data directories, owned by that environment's user. For production it restores the
# database from the Litestream replica when the file is missing, and then leaves <db>.restored: on
# start the app revokes every session and clears what points at a file the backup does not hold
# (src/app-api/restore.ts). litestream.service starts after turnout@production, so the restore never
# races the replication.
set -euo pipefail

instance="$1"
user="turnout-$instance"
install -d -o "$user" -g "$user" -m 0700 "$(dirname "$DB_PATH")" "$FILES_DIR"
if [ "$instance" = "production" ] && [ ! -e "$DB_PATH" ]; then
  set -a
  # shellcheck disable=SC1091
  . /etc/turnout/litestream.env
  set +a
  # -if-replica-exists: a first boot with an empty bucket starts with a new database.
  litestream restore -config /etc/litestream.yml -if-db-not-exists -if-replica-exists "$DB_PATH"
  if [ -e "$DB_PATH" ]; then
    touch "$DB_PATH.restored"
    chown "$user:$user" "$DB_PATH" "$DB_PATH".*
    chown "$user:$user" "$DB_PATH"-* 2>/dev/null || true
  fi
fi
