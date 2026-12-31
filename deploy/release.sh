#!/usr/bin/env bash
# Runs on the host as root, from the release directory deploy.sh unpacked:
#   bash /srv/turnout/releases/<sha>/deploy/release.sh <sha>
# Installs dependencies, installs the units and configs from this release, points
# /srv/turnout/current at it, restarts staging, checks its health, and only then restarts
# production and checks that. On a failed check it points current back at the previous release,
# unless this release has already migrated a database that one would open: an older build
# refuses a newer database, so then the only way is a newer release (docs/technical/runbook.md).
set -euo pipefail

sha="$1"
dir="/srv/turnout/releases/$sha"
cd "$dir"

# The server workspace and the contract only; --ignore-scripts skips lefthook and app tooling.
sudo -u turnout HOME=/srv/turnout /usr/local/bin/bun install --frozen-lockfile --ignore-scripts \
  --filter hydsocial-communitie-sync --filter @turnout/contract
chmod 0755 deploy/*.sh

install -m 0644 deploy/turnout@.service deploy/turnout-admin.service deploy/turnout-sync.service \
  deploy/turnout-sync.timer deploy/turnout-posts.service deploy/turnout-posts.timer /etc/systemd/system/
install -m 0644 deploy/litestream.yml /etc/litestream.yml
install -m 0644 deploy/Caddyfile /etc/caddy/Caddyfile
systemctl daemon-reload

# The schema version of an environment's database, empty when there is no file. Read as its own
# user, so that no file of root's is left beside it.
schema() {
  [ -e "/data/$1/$1.db" ] || return 0
  sudo -u "turnout-$1" DB="/data/$1/$1.db" /usr/local/bin/bun -e 'const { Database } = require("bun:sqlite");
    console.log(new Database(process.env.DB, { readonly: true }).query("PRAGMA user_version").get().user_version)'
}
staging_schema="$(schema staging)"
production_schema="$(schema production)"
# moved <env> <version before>. Also when it cannot be read any more: switching back would then be a guess.
moved() {
  local now
  now="$(schema "$1")" || return 0
  [ "$now" != "$2" ]
}

# Staging that is down already was most likely stopped by an earlier failed release, because the previous one cannot open its database.
staging_was_up=0
if curl -sf --max-time 5 http://127.0.0.1:3002/api/app/v1/health >/dev/null; then staging_was_up=1; fi

# The sync and the reader of posts run from current and migrate production's database when they start. So they wait until this release is
# through, whatever becomes of it. A run missed meanwhile starts then (Persistent=true).
paused=()
for timer in turnout-sync.timer turnout-posts.timer; do
  if systemctl is-enabled --quiet "$timer"; then paused+=("$timer"); fi
done
if [ "${#paused[@]}" -gt 0 ]; then
  trap 'systemctl start "${paused[@]}" || echo "Could not start ${paused[*]} again: start them by hand." >&2' EXIT
  systemctl stop "${paused[@]}"
fi

previous="$(readlink -f /srv/turnout/current 2>/dev/null || true)"
ln -sfn "$dir" /srv/turnout/current.new && mv -T /srv/turnout/current.new /srv/turnout/current

# Production starts only once its env file has the required values; until then staging runs alone.
units=(turnout@staging)
if grep -q '^GRIEVANCE_NAME=.' /etc/turnout/production.env; then
  units+=(turnout@production turnout-admin)
fi

# healthy <unit> <port>: the app answers, and so does a page of the site, which the app's own check does not look at.
healthy() {
  timeout 90 bash -c "until curl -sf http://127.0.0.1:$2/api/app/v1/health >/dev/null && curl -sf http://127.0.0.1:$2/ >/dev/null; do sleep 1; done" || {
    echo "Health check failed for $1" >&2
    journalctl -u "$1" -n 30 --no-pager >&2
    return 1
  }
}

# fail <restarted units>: back to the previous release where that is safe, and exit.
fail() {
  local again=("$@")
  if [ -z "$previous" ] || [ "$previous" = "$dir" ]; then exit 1; fi
  if moved production "$production_schema" || { [ "${#units[@]}" -eq 1 ] && moved staging "$staging_schema"; }; then
    echo "NOT switching back: this release has migrated the database, and $previous refuses to open it." >&2
    echo "Roll forward: fix the fault and deploy a newer release (docs/technical/runbook.md, Roll back)." >&2
    exit 1
  fi
  echo "Rolling back to $previous" >&2
  ln -sfn "$previous" /srv/turnout/current.new && mv -T /srv/turnout/current.new /srv/turnout/current
  if [ "$staging_was_up" -eq 0 ] || moved staging "$staging_schema"; then
    if [ "$staging_was_up" -eq 0 ]; then
      echo "Staging is stopped: it did not answer before this release either, so $previous may not open its database. Roll forward with a newer release." >&2
    else
      echo "Staging is stopped: its database is migrated and $previous refuses to open it. Roll forward with a newer release." >&2
    fi
    systemctl stop turnout@staging
    again=("${again[@]:1}")
  fi
  if [ "${#again[@]}" -gt 0 ]; then systemctl restart "${again[@]}"; fi
  exit 1
}

systemctl enable --now caddy >/dev/null
systemctl reload caddy
systemctl enable "${units[@]}" >/dev/null
systemctl restart turnout@staging
healthy turnout@staging 3002 || fail turnout@staging

if [[ " ${units[*]} " == *" turnout@production "* ]]; then
  systemctl restart turnout@production turnout-admin
  healthy turnout@production 3000 || fail "${units[@]}"
  if [ -e /etc/turnout/litestream.env ]; then
    systemctl enable --now litestream >/dev/null
    systemctl restart litestream
    grep -q '^LITESTREAM_HEARTBEAT_URL=.' /etc/turnout/litestream.env ||
      echo "WARNING: nobody is told when the backups stop: LITESTREAM_HEARTBEAT_URL is empty in /etc/turnout/litestream.env." >&2
  else
    echo "WARNING: production is NOT backed up: /etc/turnout/litestream.env is missing. Run deploy/deploy.sh setup." >&2
  fi
  systemctl enable --now turnout-sync.timer turnout-posts.timer >/dev/null
fi

# Keep the five newest releases.
ls -1dt /srv/turnout/releases/*/ | tail -n +6 | xargs -r rm -rf
echo "Released $sha: ${units[*]}"
