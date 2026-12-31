# Runbook

Short steps for the operator. Written 2026-10-27 with the M2 server work. The restore drill
is in `docs/technical/deploy.md`. This file holds
no secret and no personal data. Names of settings are in `.env.example`.

## Where alerts come from

The server sends an alert to `OPERATOR_ALERT_WEBHOOK_URL` (a chat webhook that takes
`{"text": "..."}`). Production does not start without it. Elsewhere an alert goes to the process log when none is set. Each kind of alert is
sent at most once an hour, and `source_stale` once a day, so a loop of failures is one message. No alert holds a member's data or the text of an error.

Two things cannot be told by the server, because it is what has stopped. An outside monitor asks for `https://<domain>/` and
`https://<domain>/api/app/v1/health` and watches the certificate's end date. Another check waits for Litestream's pings
(`LITESTREAM_HEARTBEAT_URL`). The owner sets both up (`docs/technical/release-gate.md`, items 11 and 11a).

## What breaks, who is told, how fast, what to do

"Alert" is a message on the webhook.

| What breaks | Who is told | How fast | What to do |
|---|---|---|---|
| The host, Caddy, the domain or the app is down | The outside monitor | Its own interval, 5 minutes or less | `systemctl status caddy turnout@production`, then `journalctl -u turnout@production -n 100`. systemd starts the app again by itself after a crash |
| The certificate is not renewed | The outside monitor | Days before it ends, as set there | `journalctl -u caddy`. Ports 80 and 443 have to be open and the DNS has to point here |
| The database cannot be written, or the ticker stopped (`/health` is 503) | The outside monitor, and an alert `ticker_step ...` while the process can still send one | At once for the database, 5 minutes for the ticker | `df -h /data`. Then `systemctl restart turnout@production` |
| A page of the site throws | Alert `server_error site` (a request with a malformed address is a 400 and alerts nobody) | At once | The log line with `"method":"SITE"` says where in the code (`where`). If a release did it, see Roll back below |
| A route of the app throws | Alert `server_error <route>` with a request id | At once | Find the request id in the log. `where` says where in the code |
| A source has had no good sync: its site changed, it blocks us, runs are stopped, or the timer is off | Alert `source_stale <source>` | 13 hours after the last good one, then once a day | "A source is stale" below |
| Pushes are refused | Alert `push_<code>` | With the send, or about 15 minutes later with the receipt | `InvalidCredentials`: the FCM key in EAS is missing or of another project. `send_failed`: Expo did not take a part, look at its status page. The admin's Failed notices page has the rest |
| The push service cannot be reached | Alert `ticker_step push` | At once | Nothing at first: the notices are tried again until they are too old |
| The backups stop | The check behind `LITESTREAM_HEARTBEAT_URL` | Its own grace time, about 15 minutes after the last ping | `journalctl -u litestream`. The usual causes are a key that ended, a full or unpaid bucket. Until it works the disk has the only copy |
| Production starts with no backup, or one that nobody watches | A WARNING in the output of `deploy.sh` | At the release | Run `deploy/deploy.sh setup` with the `LITESTREAM_*` values |
| Files on S3 cannot be reached at night | Alert `ticker_step housekeeping` | About 20 seconds into the sweep | It tries again on each tick. Look at the bucket and its key |
| Sign-in codes cost more, or reach the day's cap | Alerts `otp_spend_<level>`, `otp_daily_cap` | Within 30 seconds, at once | The sections on sign-in codes below |
| Views or clicks are not counted | Alert `site_stats <route>` | At once | "Numbers and searches" below |
| Hosts' posts or ads are not read | Nobody. The admin's To review page says so | When someone looks | "Hosts' Instagram posts are not read" below |
| The webhook itself does not work | Nobody. The alert goes to the log, and `source_stale` and the spend alerts are tried again on each tick | | Send a test message to it every now and then |

## A source is stale

People still see the source's old events, and each day has fewer.

1. Open the source on the admin's Sources page. `failed` has the error. `unhealthy` means that it gave less than half of what it usually does.
   No new runs at all means that the timer is off or that runs are stopped: `systemctl list-timers` and `journalctl -u turnout-sync`.
2. `failed`: open the site in a browser. If it works there and not from the host, it blocks us. If its pages look different, the parser
   in `src/ingestion/sources/` needs a change.
3. `unhealthy`: count the events on the site. When it really has fewer now, there is nothing to do: after 28 runs that agree, a week, the new
   size counts and dropped events leave the site again. When it has as many as before, our parser is broken. Fix it inside that week,
   because after it the events that we no longer read are taken off the site.
4. To stop a source for good, set its `is_enabled` to 0. That takes its events off the site and ends the alert. A source that is turned on
   again is told as stale once, until its first good sync.

## Sign-in codes: daily cap reached

Symptom: an alert `otp_daily_cap` and members seeing "sign in is paused for today" (503 `otp_cap_reached`).
The cap protects the WhatsApp prepaid balance.

1. Look at the day's sends in the log and the Meta billing page. A sudden jump from few numbers is
   abuse; a spread over many numbers is real demand.
2. If it is real demand and the balance allows it, raise `OTP_DAILY_CAP` in the host environment and
   restart. Raise it by small steps.
3. If it is abuse, one address stops at 60 codes a day, so it takes several to use up the cap. While it runs, raise
   `OTP_DAILY_CAP` as far as the balance and Meta's messaging limit allow and restart, so that real people get in. Every restart keeps
   the day's counts. Put it back when the flood is over. Leave the cap in place when the balance or a quality warning from Meta says stop.
4. The count resets at midnight IST.

## Sign-in codes: spend alert

Alerts fire at 500, 1,000 and 1,500 INR of estimated spend in a month (sends times the price in
`src/social/model/tunables.ts`). Compare with the Meta billing page. The SPEC 9.1 cap is 2,000 INR
a month for everything. To stop spend at once, set `OTP_DAILY_CAP` to a small number and restart.

## Sign-in codes: not arriving

1. Check the challenge's `delivery_status` in the database (`sent`, `delivered`, `read`, `failed`,
   `undeliverable`); the app is told only `sent` or `failed`. `undeliverable` usually means the number is not on WhatsApp.
2. Check the Meta business portfolio for a quality or messaging-limit warning, and the prepaid
   balance (https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing/prepaid-billing/).
3. Check the webhook is registered and the signature secret matches `WHATSAPP_APP_SECRET`. A wrong
   secret shows as 401 answers in the log and statuses stuck at `sent`.
4. Members blocked after "I didn't request a code" get no code for 24 hours by design.

One number gets at most 3 codes in 15 minutes and 10 a day from one address, and 20 a day from all addresses together. Someone who
says they never get a code, and who did not ask 20 times, may be somebody's target: the count starts again at midnight IST.

## Suspend or ban

A suspension ends the person's sessions, but the access token they hold still works for up to 15 minutes, for one thing only: deleting
their own account. After that the same number can sign in as a new member with nothing of the suspension on it, and can review inside
the window again. So use Ban when the person must stay out. A ban keeps a scrambled form of the number, and the sign-in refuses it.

## Rotate the access token signing key

1. Generate a new ES256 key pair offline. Do not paste it in chat or a ticket.
2. Set `AUTH_JWT_PREVIOUS_PUBLIC_KEY` to the current public key, then set the new pair in
   `AUTH_JWT_PRIVATE_KEY` and `AUTH_JWT_PUBLIC_KEY`, and restart. Tokens signed by the old key stay
   valid until they expire (15 minutes), so nobody is signed out.
3. After the access token lifetime has passed, remove `AUTH_JWT_PREVIOUS_PUBLIC_KEY`.
4. Changing `OTP_PEPPER` ends all pending codes and resets the rate limits. Changing `BAN_PEPPER`
   makes the existing ban list match no one, so do not change it without rebuilding the list.
   Changing `FILE_LINK_SECRET` only invalidates links already handed out (5 minutes).

## Maps: spend alert or a strange key

Follow in order: (1) disable Maps SDK for Android in the `turnout-maps` project; (2) read usage in
the Cloud console, by credential; (3) check the key's API and Android app restrictions are still
the ones in `docs/technical/plans/mobile-accounts.md`; (4) rotate the key and update the EAS variable if the
restrictions were off. A budget alert does not stop spend, so step 1 comes first. See
`docs/technical/google-setup.md`.

## The host

- Logs: `journalctl -u turnout@production -f` (or `turnout@staging`, `turnout-admin`, `turnout-sync`, `turnout-posts`, `litestream`, `caddy`).
- Admin: `ssh -L 3001:127.0.0.1:3001 <user>@<host>`, then open `http://localhost:3001`.
- Roll back: only to a release that knows the same schema steps. A release with a new numbered step migrates the database when it starts,
  and an older build refuses to open a newer database, so switching back would take production down. After such a release the fix is to
  roll forward: correct the fault, or revert the commit but keep its step in `STEPS`, and deploy that. To check, compare what
  `sudo -u turnout-production DB=/data/production/production.db bun -e 'const { Database } = require("bun:sqlite"); console.log(new Database(process.env.DB, { readonly: true }).query("PRAGMA user_version").get())'`
  prints with the number of steps in the older release's `src/migrate.ts`. When they are the same:
  `sudo ln -sfn /srv/turnout/releases/<older sha> /srv/turnout/current && sudo systemctl restart turnout@staging turnout@production turnout-admin`.
  Staging opens its own database with the same code, so the same check holds for `/data/staging/staging.db`. The five newest releases are kept.
- A release that fails: `release.sh` restarts staging first and leaves production running until staging answers. It switches back by
  itself only while the databases are as they were. "NOT switching back" means that production's is already migrated: roll forward.
  "Staging is stopped" means that only staging's is, by this release or by a failed one before it: production runs the older release, and
  staging comes back with the next good one. It is also what happens when staging was down for another reason before the release.
- Backups: `sudo sh -c 'set -a; . /etc/turnout/litestream.env; litestream ltx -config /etc/litestream.yml /data/production/production.db'` lists what
  the bucket holds. Without the env file it says "bucket required".
  To restore, follow the recovery drill in `docs/technical/deploy.md`: a restore signs every member out and sends
  back what points at a lost file.

## The site is up but members or events are missing

The newest backup then holds the same empty or damaged database, so the recovery drill would bring that back. Go to an earlier point instead,
within 7 days, because older backups are gone.

1. `sudo systemctl stop turnout-sync.timer turnout-posts.timer litestream turnout-admin turnout@production`, and move the database away:
   `sudo mkdir /root/before && sudo mv /data/production/production.db* /root/before/`.
2. As root (`sudo -i`), with a time in UTC from before the damage:

   ```sh
   set -a; . /etc/turnout/litestream.env; set +a
   db=/data/production/production.db
   litestream restore -config /etc/litestream.yml -timestamp 2027-01-15T08:00:00Z "$db"
   touch "$db.restored" && chown turnout-production:turnout-production "$db"*
   ```

3. `sudo systemctl start turnout@production`, look at the site, then
   `sudo systemctl start litestream turnout-admin turnout-sync.timer turnout-posts.timer`.
4. Do step 5 of the recovery drill (`docs/technical/deploy.md`): erasures, bans and locations from after that time.

## Hosts' Instagram posts are not read

The admin's To review page says when each account was last read, and why that account's own read failed. A refusal by Treg stops the whole run
and is on no account: the page then says "N not read for 2 days", and the reason is only in the journal and in the answer to Read now. `journalctl -u turnout-posts` has one line per account
and a total. `systemctl start turnout-posts` runs it again and reads only the accounts that were not read in the last 20 hours.

- "TREG_TOKEN is not set": add it to `/etc/turnout/production.env` and restart `turnout-admin`.
- "Treg did not accept our key", "no money left", "asked too often": the run stopped at once, and every account waits. Look at the account on
  treg.to. To change the key, make a new one there, put it in `production.env`, restart `turnout-admin`, and revoke the old one.
- "a form we do not know" on every account: Treg changed its answers. The reader needs a change (`fetchPosts` in `src/ingestion/instagram.ts`).
  Until then paste the posts by hand.
- To stop reading, remove `TREG_TOKEN` and restart `turnout-admin`.

## The ads are not searched

The same run searches Meta's Ad Library after the accounts: each search about once a week, with one line and a total in `journalctl -u turnout-posts`.
A search that fails does not make the service fail. The admin's To review page says "N searches did not work" beside "Hosts found in ads", and why.

- To run them now, with no account read or paid for, as the service's user and with its settings: `bun src/cli.ts read-posts --ads-only --db <path>`.
  It does only the searches that did not work in the last 6 days. To do one again sooner, delete its row in `ad_search`.
- "asked too often": the free calls of the day are used up, about 30. The searches that are left run the next morning.
- "a form we do not know": Treg changed its answers. `answerSchema` and `adSchema` in `src/ingestion/ads.ts` need a change.
- To stop the searches and keep reading the accounts, empty `SEARCHES` in `src/ingestion/ads.ts` and release. Removing `TREG_TOKEN` stops both.

## The event agent (`sync --sources agent:grok`)

It is on no timer and `setup.sh` does not install it. Do not run it on the production host, or on your own account's machine as it is. The agent reads pages
that strangers write, every tool call is approved without asking, and it can write a file anywhere its user can. A page could make it
change your shell's start file or your SSH keys. It gets only `PATH`, `HOME` and `LANG` from us, and none of our keys, but the MCP
servers of its own setup stay within its reach. Before a real run, put it in a container or under `systemd-run`, with only the run's
folder (`agent-runs/`) and the database's folder writable and a grok setup with no MCP servers.

## Photos and files

Photos and ticket files are not in the Litestream backup. A lost disk means members upload again: after
a restore the app clears every photo whose file is gone (the member is unmatchable until they add one)
and sends back every pending ticket whose file is gone as unreadable.
A nightly sweep deletes files that no row points to. To check the sweep, look for its marker row
`sweep:files` in `rate_bucket` (its window start is the last run).

## Deleting an account on request

A person without the app writes to the grievance officer (the `/delete-account` page promises an answer and the deletion within 7
days). Confirm the request with them first: the message has to come from the number on the account, or the operator asks them
through that number. Then open the admin Accounts page, type the number (or the member id), and use Erase on request and confirm.
This is the same erasure as the in-app deletion: the tombstone and the consent records stay, the last location and the files are deleted, open plans
leave through the loss rule, and nothing goes on the ban list, so the person can sign up again. It writes a `member_erase_request`
`operator_action` row and does not need `BAN_PEPPER`. Never use Ban for this: it blocks the number.

## Removing someone's usage data from PostHog

Deleting an account does not delete what PostHog holds (owner's decision of 2026-12-23). The privacy notice tells people to write
to the grievance officer for that, so this is the only way it happens. PostHog knows the person by the member id.

1. Find the member id first. On the admin Accounts page, look the person up by phone and note the id. Do this before Erase on
   request, because erasing deletes the phone number and nothing links the two afterwards.
2. In PostHog open Persons, search for the id, and delete the person together with their events and recordings
   (https://posthog.com/docs/privacy/data-storage). Events go in a batch job, so they can take days.
3. Tell the person when it is done, inside the 15 days the notice promises.

If the account is already gone, ask when they deleted it and look for one `member` row with `deleted_at` at that time. If more than
one fits, or none does, say that we can no longer tell which record is theirs. Do not guess, and do not delete a stranger's record.

When someone asks to have everything erased, that includes PostHog: do both in one sitting.

## Numbers and searches

- The admin's Numbers page has people and opens per host and event, and Searches has what people typed and did not find. A host's
  page there has "Copy for WhatsApp", which holds totals only. Never send a host anything else from it.
- An alert `site_stats` means counting a page view, a booking link or a search failed. The person still got the page or was sent to
  the booking site. Read the log line with route `site-view`, `go` or `search-log`; a full disk or a locked database is the usual
  cause. A page, a link or a map search waits about 0.2 s for a lock and then goes on uncounted.
- Our own phones count until their member ids are in `STATS_EXCLUDED_MEMBERS`. The app server and the admin both read it, so
  restart both after a change. Their saves, follows and "I went" then leave the Numbers pages at once. Views and booking taps
  already written stay, and so do their reviews, because the public pages count those too.

## Staging

`TURNOUT_ENV=staging` uses the fake sender and the seed in `scripts/seed-staging.ts`. Re-running the
seed resets seeded sessions. `POST /__test/otp` and `POST /__test/clock` need `STAGING_TEST_TOKEN`
and do not exist in production. The token must be at least 32 characters.
