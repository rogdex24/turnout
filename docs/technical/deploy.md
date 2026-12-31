# Deploy

Status: the host is a VPS the owner already pays for, with backups to an S3-compatible bucket
(plan section 9). The deploy files are in `deploy/` and are tested on a local copy of the host layout;
nothing has run on the real VPS yet. The first deploy waits for the SSH access, the domain and the
bucket values listed below.

## What runs

One process: `bun src/cli.ts serve --db /data/production/production.db --port 3000`. It serves the public site,
the public JSON API and the app API under `/api/app/v1/`, and runs the ticker in the same process
(one lease holder; `--no-ticker` turns it off, which the end-to-end server uses). Staging is a
second service with its own DB, its own file directory and `TURNOUT_ENV=staging`, on
`staging.<domain>`. The admin console (`bun run admin`) stays on `127.0.0.1` behind an SSH tunnel.

Settings are environment variables. `.env.example` lists every name with an empty value. On the
host they go in a file outside the repository that the service manager reads. Nothing secret is in
the repository, in EAS, or in CI, except the items `docs/technical/plans/mobile-accounts.md` puts there.

## Environments

| `TURNOUT_ENV` | Sender | Secrets and keys | Test routes | Notes |
|---|---|---|---|---|
| `production` | WhatsApp and Expo push only. `OTP_SENDER=fake` and `PUSH_SENDER=fake` are refused | All required; startup fails with the list of missing names | None. `/__test/*` is not in the route table | Needs the `GRIEVANCE_*` block and `OPERATOR_ALERT_WEBHOOK_URL` |
| `staging` | Fake by default; never messages anyone | A missing secret is replaced by a random one for that run (sessions end at a restart) and the log says which | `POST /__test/otp` and `POST /__test/clock`, only with `STAGING_TEST_TOKEN` | Sign-in only for numbers in `TEST_PHONE_ALLOWLIST` |
| `development` | Fake unless `OTP_SENDER=whatsapp` | Same as staging | Same as staging | Must be set on purpose: `serve` refuses to start when `TURNOUT_ENV` is unset |
| `test` | Injected by the test | Fixed per test | In tests | In-memory object store |

## File storage

Photos and ticket files go through one `ObjectStore` (`src/utils/objectStore.ts`). Keys are lower
case. Members get signed, short-lived links (`FILE_LINK_SECRET`, 5 minutes) and never a bare path.

| `OBJECT_STORE` | Where | Use |
|---|---|---|
| `disk` (default) | `FILES_DIR` (default `data/files`). Writes a temp name then renames, mode 0600, `Cache-Control: private, no-store` | Production on a single host, staging, development |
| `s3` | `S3_BUCKET`, `S3_ENDPOINT`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` through Bun's `S3Client` | Only if the host slot comes with an object bucket |
| `memory` | The process | Tests only, the default when `TURNOUT_ENV=test` |

The admin process reads the same store, so it needs the same `FILE_LINK_SECRET`, `OBJECT_STORE` and
`FILES_DIR` (or `S3_*`) to show ticket files and handle photos. With the secret unset, or with `memory`,
the admin shows no file link and the queues still work. The admin signs its own 5 minute links and
serves them itself; the app's files route never serves a `tickets/` key.

A nightly sweep deletes files no row points to. **Photos and tickets are not in the Litestream
backup**, which covers the SQLite file only. On `disk`, a lost disk means members upload their photo
again, and a production start logs a warning and sends one operator alert (`files_not_backed_up`)
saying so. The photos of places are in the same store under `places/`: after a lost disk, run
the import again and it fetches the ones that are gone. Keep `FILES_DIR` on the same volume as `/data` and outside the web root.

The import in production. It needs the settings only root can read and has to write as the app's user, so systemd starts it, as it does the app:

```
sudo systemd-run --pipe --wait --uid=turnout-production --gid=turnout-production \
  -p EnvironmentFile=/etc/turnout/production.env -p WorkingDirectory=/srv/turnout/current \
  /usr/local/bin/bun src/cli.ts places-import --db /data/production/production.db
```

### Owner step: move files to an S3 bucket

Do this before real members upload photos. `OBJECT_STORE=s3` is optional in the code, so production
still starts on `disk` until this is done.

1. Create a private bucket for files, separate from the Litestream bucket (or a separate prefix in it
   with its own key). Block all public access.
2. Turn on bucket versioning, so a file deleted or overwritten by mistake can be restored. Add a
   lifecycle rule that expires noncurrent versions after 30 days; the app already deletes ticket
   files on its own schedule, and old versions must not keep them longer than that.
3. Create an access key limited to that bucket with `s3:GetObject`, `s3:PutObject`,
   `s3:DeleteObject` and `s3:ListBucket`.
4. In `/etc/turnout/production.env` set `OBJECT_STORE=s3`, `S3_BUCKET`, `S3_ENDPOINT`,
   `S3_REGION`, `S3_ACCESS_KEY_ID` and `S3_SECRET_ACCESS_KEY`, and the same values in the admin's
   environment.
5. Copy what is already on disk: `aws s3 sync /data/production/files s3://<bucket>/` (or the
   provider's tool), then restart `turnout@production` and `turnout-admin`. The start no longer
   warns. Open one photo in the app and one ticket file in the admin to check. After a restore the app lines the database up with the
files that are left (see the recovery drill below).

## Settings, by group

Names only. See `.env.example` for the full list and `docs/technical/runbook.md` for what to do when one is
wrong.

- Identity of the service: `TURNOUT_ENV`, `GRIEVANCE_NAME`, `GRIEVANCE_ADDRESS`, `GRIEVANCE_EMAIL`,
  `GRIEVANCE_PHONE`, `SUPPORT_EMAIL`.
- Secrets: `OTP_PEPPER`, `BAN_PEPPER`, `FILE_LINK_SECRET`, `AUTH_JWT_PRIVATE_KEY`,
  `AUTH_JWT_PUBLIC_KEY` (and `AUTH_JWT_PREVIOUS_PUBLIC_KEY` while rotating). Generate each on the
  host; never copy a value from another environment. The admin process needs the same `BAN_PEPPER`
  as the app: the app leaves a fingerprint of its value in the database, and the admin answers 503 on
  ban, lift, reinstate and report close if its value differs or is missing.
- Sign-in codes: `OTP_SENDER`, `WHATSAPP_ACCESS_TOKEN`, `WHATSAPP_PHONE_NUMBER_ID`,
  `WHATSAPP_TEMPLATE_NAME`, `WHATSAPP_APP_SECRET`, `WHATSAPP_VERIFY_TOKEN`, `OTP_DAILY_CAP`
  and `OPERATOR_ALERT_WEBHOOK_URL`, which production needs: every alert goes there (`docs/technical/runbook.md`). Steps are in `docs/technical/meta-setup.md`.
- Review account for the Play app access form: `REVIEWER_PHONE`, `REVIEWER_OTP` and `REVIEWER_UNTIL` (production only, all
  three or none; the login is refused after `REVIEWER_UNTIL`, a date such as `2027-01-31`, so set it just past the review).
- Staging only: `STAGING_TEST_TOKEN` (at least 32 characters), `TEST_PHONE_ALLOWLIST`, `FAKE_UNDELIVERABLE_PHONES`.
- Files: `OBJECT_STORE`, `FILES_DIR`, `S3_*`.
- Push: `PUSH_SENDER` (`expo` or `fake`; production always uses `expo` and refuses `fake`), `EXPO_ACCESS_TOKEN` (optional, needed
  only with Expo's enhanced push security), `PUSH_PLATFORMS` (Android only until the Apple account exists).
- Behaviour: `MIN_APP_VERSION` (defaults to `0.2.0`, the guide app; an older build is asked to update),
  `TRUST_PROXY_HEADER` (set to the proxy's header name only when a proxy you control sets it; the header is read only from a
  loopback peer or one listed in `TRUSTED_PROXIES`, comma separated addresses).
- App links (serve `/.well-known/assetlinks.json`; the route is a 404 until the package and a fingerprint are set): `APP_LINKS_ANDROID_PACKAGE`,
  `APP_LINKS_ANDROID_SHA256` (comma-separated SHA-256 fingerprints), `APP_LINKS_IOS_APP_IDS` (later, with the Apple account).
- Numbers and analytics, all optional: `STATS_EXCLUDED_MEMBERS` (member ids, comma separated, whose views, searches and booking
  taps in the app are not counted, and whose saves, follows and "I went" the admin leaves out of its numbers; put the team's and the
  reviewer's accounts here, the id is on the admin's account page, and restart the app server and the admin after a change),
  `POSTHOG_WEB_KEY` (PostHog on the website; unset, no page carries the script) and `POSTHOG_WEB_HOST` (defaults to
  `https://us.i.posthog.com`). The counting itself needs no setting. The app's own PostHog and Sentry keys are EAS variables
  (`docs/technical/plans/mobile-accounts.md`).
- Go with a group (the event page link and the `/e/<id>/go` fallback page): `APP_LINKS_HOST` (the host the app answers on; no link is shown while it is unset)
  and `PLAY_STORE_URL` (the Play listing; until it is set the fallback page says the app is in testing on Android).
- The texts and slides on the admin's Picks page: `SITE_URL`, the website's address with `https://`. `setup.sh` writes it. Without it the
  page says that the address in the texts is not whole. Restart `turnout-admin` after setting it.
- Hosts' Instagram posts, optional: `TREG_TOKEN`, the key of treg.to. The daily reader and the admin's Read now both need it. Without it the
  timer's run says so and ends well, and posts are pasted by hand. It costs about $0.0009 per account a day. The weekly searches of ads use it too, and are free. Restart `turnout-admin` after setting it.
- Later: `SENTRY_DSN`.

## Staging and the seed

```
bun scripts/seed-staging.ts --db /data/staging/staging.db --files /data/staging/files
TURNOUT_ENV=staging FILES_DIR=/data/staging/files bun src/cli.ts serve --db /data/staging/staging.db --port 3001
```

The seed makes shows at T+2d, T+26h and T+2h and members in the states the app has to handle (new,
handle pending, handle rejected, matchable, suspended, stopped, banned, one number the fake sender
marks `undeliverable`), all on fictional `+1 202 555-01xx` numbers. It prints the allowlist and the
undeliverable list to put in `TEST_PHONE_ALLOWLIST` and `FAKE_UNDELIVERABLE_PHONES`. It is repeatable:
the same ids every time, and a re-run puts each member back in their state and ends their sessions.
It refuses to run with `TURNOUT_ENV=production`. The states that need a plan or a group (waiting,
grouped before the reveal, meet card live, group of 3, done) arrive with M3.

Until the host exists, the mobile flows run against `e2e/mobile-server.ts` on the CI machine, which
starts the server in staging mode on a free port with this seed.

## The VPS (S21)

Layout on the host:

| What | Where |
|---|---|
| Code, one directory per release, owned by `turnout` | `/srv/turnout/releases/<sha>`, `/srv/turnout/current` points at the live one |
| Databases and files, one directory per environment (mode 0700, owned by `turnout-<env>`) | `/data/production/production.db`, `/data/production/files`, `/data/staging/staging.db`, `/data/staging/files` |
| Settings (mode 0600, root only; systemd reads them before it drops to the service user) | `/etc/turnout/production.env`, `/etc/turnout/staging.env`, `/etc/turnout/litestream.env` |
| Units | `turnout@production` (port 3000), `turnout@staging` (port 3002), `turnout-admin` (127.0.0.1:3001), `turnout-sync.timer`, `turnout-posts.timer`, `litestream`, `caddy` |
| Proxy | Caddy: `<domain>` and `go.<domain>` to production, `staging.<domain>` to staging, HTTPS and HSTS |

Users. `turnout` owns the code and installs its dependencies, and runs nothing. Production runs as
`turnout-production` and staging as `turnout-staging`. Each unit can write only its own
`/data/<env>` (`ReadWritePaths`, with `ProtectSystem=strict`), so a bug or a compromise in staging
cannot open production's database or files, and neither app can change the code. Files are not the only way in: the admin takes any
request that comes from this host, and production trusts `X-Forwarded-For` from it. So `setup.sh` puts a rule in ufw's `before.rules`
and `before6.rules` that refuses staging's user any connection to ports 3000 and 3001 on this host. The rule has not run on a real
host yet, and the drill below checks it. Until it does, do not count on staging and production being apart. The admin, the
sync and the reader of posts run as `turnout-production` with `/data/production` writable; the last two cannot see the files
(`InaccessiblePaths`). The admin keeps write access to the files because erasing an account deletes
its photo and ticket files.

Files in `deploy/`:

- `setup.sh` prepares a fresh Ubuntu 24.04 host as root and is safe to run again: Bun 1.5.0 and
  Litestream 0.5.17 checked against their release checksums, Caddy from its apt repository, the
  `turnout`, `turnout-production` and `turnout-staging` users with their `/data/<env>` directories,
  the firewall (SSH, 80 and 443 only, and staging's user kept off production's ports), and the env files. It generates every secret
  (`OTP_PEPPER`, `BAN_PEPPER`, `FILE_LINK_SECRET`, the ES256 key pair, `STAGING_TEST_TOKEN`) on the
  host and never overwrites an env file that exists.
- `deploy.sh` runs on an operator machine. `deploy/deploy.sh setup <ref>` runs `setup.sh` and
  uploads the Litestream values; `deploy/deploy.sh <ref>` ships a release. It reads
  `DEPLOY_SSH_HOST`, `DEPLOY_SSH_USER`, `DEPLOY_SSH_KEY`, `TURNOUT_DOMAIN`, the
  `LITESTREAM_S3_*` values and `LITESTREAM_HEARTBEAT_URL` from the environment and sends secrets over stdin, not on a command line.
- `release.sh` runs on the host: installs dependencies, installs the units and configs from the
  release, stops the two timers, switches `current`, restarts staging, and checks its `/api/app/v1/health` and `/`. Only then it
  restarts production and checks that. The timers start again at the end, also after a failure, and catch up on a run they missed. A failed check switches back to the previous release, but
  never once production's database has been migrated, because the older build refuses to open it.
  Then the way is a newer release (`docs/technical/runbook.md`, The host).
- `prestart.sh` runs as root before each app start (`ExecStartPre=+`), so `litestream.env` stays
  unreadable to the app's user. It makes `/data/<env>` for the environment's user. For production it
  restores the database from the bucket when the file is missing and leaves `<db>.restored` next to
  it; the app acts on that marker once at start (see the recovery drill). Litestream starts after the
  production app, so the restore never races replication.
- `litestream.yml` backs up the production database only, with a snapshot every hour kept 7 days. While the database reaches the bucket it
  pings `LITESTREAM_HEARTBEAT_URL` every 5 minutes, a check on another service that tells the operator when the pings stop. Staging is
  the repeatable seed. Photos and tickets are backed up only once they are on S3 (see File storage).
- `turnout-sync.timer` syncs the event sources four times a day (00:00, 06:00, 12:00, 18:00 IST). A source gets at most 20 minutes and the
  whole run 150 (`SOURCE_LIMITS` in `src/ingestion/sync.ts`). A run that is stopped is recorded as failed.
- `turnout-posts.timer` reads the hosts' new Instagram posts once a day at 05:00 IST (`read-posts`), then searches the ads that name
  Hyderabad, each search about once a week.

Order:

1. Point the DNS A records for `<domain>`, `go.<domain>` and `staging.<domain>` at the VPS.
2. `deploy/deploy.sh setup <ref>`. Only staging starts: production refuses to start without its
   required values, and `release.sh` leaves it off until `GRIEVANCE_NAME` is set.
3. Seed staging: `sudo -u turnout-staging bun scripts/seed-staging.ts --db /data/staging/staging.db --files /data/staging/files`
   in `/srv/turnout/current`, then put the printed lists in `TEST_PHONE_ALLOWLIST` and
   `FAKE_UNDELIVERABLE_PHONES` in `staging.env` and restart `turnout@staging`. Check
   `https://staging.<domain>/api/app/v1/health`.
4. Add the production values to `/etc/turnout/production.env`: `OPERATOR_ALERT_WEBHOOK_URL`, `GRIEVANCE_*`, `SUPPORT_EMAIL`,
   `WHATSAPP_*`, `REVIEWER_PHONE`, `REVIEWER_OTP`, `REVIEWER_UNTIL`, and later `APP_LINKS_ANDROID_*`,
   `PLAY_STORE_URL` and `TREG_TOKEN`. Run `deploy/deploy.sh <ref>` again; production, the admin, Litestream and the
   two timers start.
5. Register the WhatsApp webhook (`docs/technical/meta-setup.md`) and send a code to a team phone.
6. The drill, recorded in `docs/technical/runbook.md`: kill the app process and see it restart; run the
   recovery drill below; check that one ticker lease holder exists; check that staging cannot reach production. Each of these has to
   fail to connect (`curl` exits 7 and prints `000`):
   `for port in 3000 3001; do sudo -u turnout-staging curl -s -o /dev/null -m 5 -w '%{http_code}\n' http://127.0.0.1:$port/; done`
   and `sudo -u turnout-staging curl -s -o /dev/null -m 5 -w '%{http_code}\n' 'http://[::1]:3000/'`. As `turnout-production` the first
   two answer, which shows that the ports were open. On a host that was set up before 2026-12-31, run `deploy/deploy.sh setup <ref>` again first.

## Recovery drill

A restore brings back the database as it was at the restore point, and only the database. On start
after a restore, the app (`src/app-api/restore.ts`), once:

- revokes every session, so every member signs in again. A session revoked or a refresh token rotated
  after the restore point would otherwise be live again;
- clears each photo whose file is not in the store, so that member is unmatchable until they add a
  photo again;
- sends back each pending ticket whose file is not in the store as unreadable; the member gets the
  usual rejected-ticket notice and uploads it again.

Steps:

1. `sudo systemctl stop litestream turnout-admin turnout@production`.
2. Move the database away: `sudo mv /data/production/production.db* /root/`.
3. `sudo systemctl start turnout@production`. `prestart.sh` restores the newest replica and writes
   `/data/production/production.db.restored`. The journal shows `Restored from a backup; after the
   restore: {...}` with the counts. To run the same steps after restoring a file by hand, create that
   marker, owned by `turnout-production`, before the start.
4. Check `/api/app/v1/health`, then `sudo systemctl start litestream turnout-admin`.
5. Re-apply by hand what happened after the restore point. These live only in the database, so
   nothing does it for you: an account erased since then is back (erase it again from the admin), a
   ban made since then is gone (ban again), and a ban lifted since then is back (lift it again). Keep a
   note of erasures and bans outside the host for this. Delete every row of `member_location` as well: a location someone
   removed since then is back, and their phone believes it is gone. A phone that still allows location sends its place again
   within the hour. A file whose row is older than the restore
   point is deleted by the nightly sweep.

Still open: an erasure and ban log kept outside the database, so that step 5 is automatic. It needs a
store the restore does not roll back, with its own backup; the files bucket would do once it is backed
up. Until then, back up the files directory or bucket with the database if a lost photo or ticket is
not acceptable.

Nothing but the app makes production's database, so a database that is missing while the bucket cannot be reached stays missing, and the start is
tried again until the restore works. When the site is up but its members or events are gone, use "The site is up but members or events are
missing" in the runbook, not this drill.

Rehearsed on 2026-12-31 in a throwaway Ubuntu 24.04 container with systemd, the real Caddy and Litestream and a local S3 store: setup, two
releases, the drill above (each restore under a second, with a change made 3 seconds before the loss), a killed app (a visitor waited 3 seconds),
a power cut in the middle of a write (up again in 2 seconds, nothing lost), a broken release (staging failed, it switched back, production
was never touched), staging kept off production's ports, and a real sync of the sources. Still to see on the real host: the certificate from Let's Encrypt, the DNS,
the real bucket and the outside monitors.

Acceptance: a fresh VM following this file serves the site and app API over HTTPS; a killed process
restarts; a deleted DB restores; one lease holder.
