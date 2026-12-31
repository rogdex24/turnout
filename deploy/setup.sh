#!/usr/bin/env bash
# Prepares a fresh Ubuntu 24.04 VPS for Turnout. Run as root; safe to run again.
#   TURNOUT_DOMAIN=example.com bash deploy/setup.sh
# deploy/deploy.sh runs it over SSH. It installs pinned Bun and Litestream, Caddy from its
# apt repository, the users, the directories, the firewall and the env files. It never
# overwrites an env file that exists, so values set by hand survive a re-run.
#
# Users: turnout owns the code and installs dependencies; it runs nothing. Each environment runs as
# its own system user (turnout-production, turnout-staging) that owns only /data/<env>, and cannot
# write the code. The admin, the sync and the reader of posts run as
# turnout-production.
set -euo pipefail

BUN_VERSION=1.5.0
LITESTREAM_VERSION=0.5.17
: "${TURNOUT_DOMAIN:?set TURNOUT_DOMAIN}"

export DEBIAN_FRONTEND=noninteractive
apt-get update -q
apt-get install -yq curl unzip ufw debian-keyring debian-archive-keyring apt-transport-https gnupg sqlite3

case "$(uname -m)" in
  x86_64) bun_arch=x64 ls_arch=x86_64 ;;
  aarch64) bun_arch=aarch64 ls_arch=arm64 ;;
  *) echo "Unsupported CPU: $(uname -m)" >&2; exit 1 ;;
esac

work="$(mktemp -d)"
trap 'rm -rf "$work"' EXIT

# Bun, checked against the release's SHASUMS256.txt.
if [ "$(/usr/local/bin/bun --version 2>/dev/null || true)" != "$BUN_VERSION" ]; then
  base="https://github.com/oven-sh/bun/releases/download/bun-v${BUN_VERSION}"
  curl -fsSL -o "$work/bun.zip" "$base/bun-linux-${bun_arch}.zip"
  curl -fsSL -o "$work/SHASUMS256.txt" "$base/SHASUMS256.txt"
  (cd "$work" && grep " bun-linux-${bun_arch}.zip\$" SHASUMS256.txt | sed "s/bun-linux-${bun_arch}.zip/bun.zip/" | sha256sum -c -)
  unzip -qo "$work/bun.zip" -d "$work"
  install -m 0755 "$work/bun-linux-${bun_arch}/bun" /usr/local/bin/bun
fi

# Litestream, checked against the release's checksums.txt.
if ! litestream version 2>/dev/null | grep -q "$LITESTREAM_VERSION"; then
  deb="litestream-${LITESTREAM_VERSION}-linux-${ls_arch}.deb"
  base="https://github.com/benbjohnson/litestream/releases/download/v${LITESTREAM_VERSION}"
  curl -fsSL -o "$work/$deb" "$base/$deb"
  curl -fsSL -o "$work/checksums.txt" "$base/checksums.txt"
  (cd "$work" && grep " ${deb}\$" checksums.txt | sha256sum -c -)
  dpkg -i "$work/$deb"
fi

# Caddy, from its own apt repository (https://caddyserver.com/docs/install).
if ! command -v caddy >/dev/null; then
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/gpg.key | gpg --dearmor --yes -o /usr/share/keyrings/caddy-stable-archive-keyring.gpg
  curl -1sLf https://dl.cloudsmith.io/public/caddy/stable/debian.deb.txt > /etc/apt/sources.list.d/caddy-stable.list
  chmod o+r /usr/share/keyrings/caddy-stable-archive-keyring.gpg /etc/apt/sources.list.d/caddy-stable.list
  apt-get update -q
  apt-get install -yq caddy
fi

id turnout >/dev/null 2>&1 || useradd --system --home /srv/turnout --shell /usr/sbin/nologin turnout
# The code is not secret; the service users read it and cannot change it.
install -d -o turnout -g turnout -m 0755 /srv/turnout /srv/turnout/releases
install -d -o root -g root -m 0755 /data
for env in production staging; do
  id "turnout-$env" >/dev/null 2>&1 ||
    useradd --system --no-create-home --home-dir /nonexistent --shell /usr/sbin/nologin "turnout-$env"
  install -d -o "turnout-$env" -g "turnout-$env" -m 0700 "/data/$env" "/data/$env/files"
done
# systemd reads the env files as root; no service user reads them.
install -d -o root -g root -m 0700 /etc/turnout

# Only SSH and the web ports. The app and the admin listen behind Caddy or on loopback.
ufw allow OpenSSH >/dev/null
ufw allow 80/tcp >/dev/null
ufw allow 443/tcp >/dev/null

# Staging is public and runs new code first, and the admin takes any request from this host. So staging's user cannot open a
# connection to production's ports, 3000 and the admin's 3001. The rule has to stand above ufw's own one that accepts all of loopback.
for rules in before.rules:ufw-before-output before6.rules:ufw6-before-output; do
  file="/etc/ufw/${rules%%:*}" chain="${rules##*:}"
  reject="-A $chain -o lo -p tcp -m multiport --dports 3000,3001 -m owner --uid-owner turnout-staging -j REJECT"
  grep -qxF -e "$reject" "$file" || sed -i "/^-A $chain -o lo -j ACCEPT\$/i $reject" "$file"
  grep -qxF -e "$reject" "$file" || { echo "Could not add staging's rule to $file: it has no line that accepts loopback" >&2; exit 1; }
done
ufw --force enable >/dev/null
ufw reload >/dev/null

# Generate the secrets on the host, once. Values are never copied between environments.
secret() { head -c 32 /dev/urandom | base64 | tr -d '/+=' ; }
jwt_pair() {
  openssl ecparam -name prime256v1 -genkey -noout -out "$work/ec.pem"
  local private public
  private="$(openssl pkcs8 -topk8 -nocrypt -in "$work/ec.pem" | awk 'BEGIN{ORS="\\n"} {print}')"
  public="$(openssl ec -in "$work/ec.pem" -pubout 2>/dev/null | awk 'BEGIN{ORS="\\n"} {print}')"
  rm -f "$work/ec.pem"
  printf 'AUTH_JWT_PRIVATE_KEY="%s"\nAUTH_JWT_PUBLIC_KEY="%s"\n' "$private" "$public"
}
write_env() {
  local name="$1" port="$2" extra="$3" file="/etc/turnout/$1.env"
  [ -e "$file" ] && return 0
  umask 077
  {
    echo "# Written by deploy/setup.sh. Edit by hand; a re-run keeps this file."
    echo "TURNOUT_ENV=$name"
    echo "TURNOUT_PORT=$port"
    echo "DB_PATH=/data/$name/$name.db"
    echo "FILES_DIR=/data/$name/files"
    echo "TRUST_PROXY_HEADER=x-forwarded-for"
    echo "OTP_PEPPER=$(secret)"
    echo "BAN_PEPPER=$(secret)"
    echo "FILE_LINK_SECRET=$(secret)"
    jwt_pair
    printf '%b' "$extra"
  } > "$file"
  chown root:root "$file"
  chmod 0600 "$file"
}
write_env staging 3002 "STAGING_TEST_TOKEN=$(secret)$(secret)\nAPP_LINKS_HOST=staging.${TURNOUT_DOMAIN}\n"
# Production refuses to start until the OPERATOR_ALERT_WEBHOOK_URL, GRIEVANCE_* and WHATSAPP_* values are added
# (docs/technical/deploy.md). That is on purpose: staging goes first.
write_env production 3000 "OTP_SENDER=whatsapp\nPUSH_SENDER=expo\nSITE_URL=https://${TURNOUT_DOMAIN}\nAPP_LINKS_HOST=go.${TURNOUT_DOMAIN}\n# Add: OPERATOR_ALERT_WEBHOOK_URL, GRIEVANCE_*, SUPPORT_EMAIL, WHATSAPP_*, REVIEWER_PHONE, REVIEWER_OTP, REVIEWER_UNTIL, APP_LINKS_ANDROID_*, PLAY_STORE_URL, STATS_EXCLUDED_MEMBERS, POSTHOG_WEB_KEY, TREG_TOKEN\n"

# Caddy reads the domain from its own env file.
install -d /etc/systemd/system/caddy.service.d
printf 'TURNOUT_DOMAIN=%s\n' "$TURNOUT_DOMAIN" > /etc/caddy/turnout.env
printf '[Service]\nEnvironmentFile=/etc/caddy/turnout.env\n' > /etc/systemd/system/caddy.service.d/turnout.conf

# Litestream reads the S3 values from litestream.env (uploaded by deploy.sh) and starts after
# the production app, which restores the database first when it is missing.
install -d /etc/systemd/system/litestream.service.d
printf '[Unit]\nAfter=turnout@production.service\n[Service]\nEnvironmentFile=/etc/turnout/litestream.env\n' \
  > /etc/systemd/system/litestream.service.d/turnout.conf

systemctl daemon-reload
echo "Setup done for ${TURNOUT_DOMAIN}."
