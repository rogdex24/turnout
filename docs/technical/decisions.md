# Decisions

## 2026-10-10: use Grok for the agent source; park Gemini and Antigravity

Decision. `agent:grok` is the agent source we use. `agent:gemini` and `agent:agy` stay
parked and are not run. Revisit Gemini once the process is streamlined, and then only as
a tool-calling step inside our own pipeline, not as a source that finds events itself.

Evidence. Pilot on one seed (`events.communitie.in/hyderabad`, events for Oct 10 and 11),
run against `data/pilot.sqlite`, one run per harness.

| | Grok | Gemini | agy |
|---|---|---|---|
| Wall time | 12m 1s | 8s | 8m 52s |
| Emitted | 69 | 0 | 23 |
| Accepted | 52 | 0 | 15 |
| Rejected | 17 | 0 | 8 |
| Accepted rows matching a Communitie row | 49 of 52 | n/a | 13 of 15 |

Why not Gemini. The CLI fails at login: "This client is no longer supported for Gemini
Code Assist for individuals", with a pointer to Antigravity. No model call is made, so
this says nothing about its quality.

Why not agy. It found a third of what Grok found on the same page, and its accepted
events were a subset of Grok's. No flag removes its shell: `--sandbox` limits terminal
commands only, and it used the shell to write and run a download script that read a file
from its own state directory. Too loose to run unattended.

Why Grok. It found the most events, and `--tools web_search,web_fetch,write_file` gives
it the narrowest tool scope of the three.

Caveats. One seed and one run each. Communitie is also a Tier A source, so it is the easy
case. Test Grok on a venue site with no API before drawing wider conclusions.

Follow-ups for Grok.
- The verifier rejected 10 real events because the agent reformatted the date quote
  (allevents.in writes "Sat, 10 Oct 2026 • 7:00 PM (IST)", the agent quoted "Sat, 10 Oct,
  2026 at 07:00 pm IST"). Consider matching on day, month and time tokens.
- Grok still loads the operator's MCP servers (a Playwright server appeared in the run
  directory). Block them.
- Open question Q13 (vendor terms for unattended use of a consumer subscription) still
  applies before any scheduled run.

Update 2026-10-10. The operator confirmed Grok only. The Gemini and agy harnesses, the
Gemini policy file and their doc mentions are removed. The Harness table keeps its shape,
so adding a harness later is one entry plus one registry line.

Update 2026-10-10 (later). The date check now verifies by parts (day, month, time within
60 characters), and run directories sit next to the --db file. Verification run on a copy
of the pilot DB: 53 emitted, 43 accepted, 0 rejections for date formatting (was 10 of 17).
The Grok MCP follow-up is still open.

## 2026-10-27: mobile stack confirmed; odiff for visual diffs, our own chat, WhatsApp codes

Decision. The mobile stack in plan section 2 stands, and the four Week 1 questions in
`docs/technical/plans/mobile-app-brief.md` are answered. The monorepo works with Expo and Metro, so the
app lives in `apps/mobile` under Bun workspaces. Maps use `react-native-maps` 1.29.11. Visual
diffs use `odiff-bin` 4.5.0 at threshold 0.1, with baselines in Git LFS. The identity vendor is
dropped. The group thread is our own, polled while the screen is focused. Sign-in codes go by
WhatsApp, with no SMS. The full table with versions, sources and publish dates is
`docs/technical/plans/mobile-stack.md`.

Evidence. Expo's monorepo guide (https://docs.expo.dev/guides/monorepos/) and its map view page
for SDK 58 (https://docs.expo.dev/versions/v58.0.0/sdk/map-view/). Every version was read from
the npm `time` entry on 2026-10-27 and held to the 14-day rule at the scaffold date,
2026-10-29 19:40 UTC. `odiff-bin` 4.5.0 is installed and the diff script runs against generated
sample PNGs (same, changed, missing, new, resized) in `test/visualDiff.test.ts`.

Why. A monorepo keeps `@turnout/contract` one source for the server and the app. `expo-maps`
needs iOS 17, and the plan supports iOS 16.4. odiff is free and fast, and a threshold of 0.1
leaves room for anti-aliasing. The identity check is gone from v1, replaced by the handle check
and the ban list. A text thread for one group needs none of a chat SDK's moderation and read
state. WhatsApp codes cost about 0.136 INR each with GST and have one-tap autofill on Android.

Caveats. Uniwind against NativeWind is not decided: the F8 spike on 2026-10-30 and 2026-11-02
decides it, and NativeWind 4.2.7 stays as the fallback until after M5. Several Expo-managed
versions are candidates that `expo install` may move at the scaffold. `posthog-react-native`
4.84.2, `react-hook-form` 7.91.0, `@tanstack/react-query` 5.105.0 and `eas-cli` 26.0.0 are under
14 days old today, so older versions are listed. Baseline LFS use is an estimate (about 168 MB a
set, about 2 GB a month of bandwidth) until the first snapshot on 2026-11-02. The iOS gaps (no
TestFlight, real iPhone, universal links, iOS push, or App Store listing) are listed in
`docs/technical/plans/mobile-visual-testing.md`.

## 2026-10-27: M2 server, where the build differs from the plan or fills a gap

Decision. Each item below is a choice made while building S1 to S6, S16 and S20 where the plan was
silent, or where it could not be followed as written. Each keeps the plan's intent.

1. **The contract lives in `packages/contract`, not `src/`.** The plan's file list says
   `packages/contract/src/*.ts`; the workspace from F-tasks puts the files at `packages/contract/*.ts`
   and `packages/contract/app/*.ts`. The server imports `@turnout/contract`. `FIRST_NAME_MAX` is 40, not
   30, so long first names in common use fit; the app reads the same constant.
2. **`rate_bucket.window_start` is epoch seconds.** Every other table uses ISO UTC text. A rate window
   is arithmetic (floor to the window), so integers avoid parsing on each request. `docs/technical/data-model.md`
   section 13 says so.
3. **`otp:sends` is kept 62 days.** The monthly spend alert needs the previous and current month, so
   the one counter outlives the usual one-window retention. No phone or address is in it.
4. **A distinct 503 `otp_cap_reached`.** The plan says every refusal is one generic `sign_in_unavailable`
   except 429 and the tripped cap. The cap answer is a different status and code so the app can show
   "try again tomorrow" and not "this number cannot sign in". `sign_in_unavailable` itself is 403.
5. **The ban list stands in as `member.status = 'banned'` until M4.** S25 (the keyed-hash ban list) is
   not in this stream. Sign-in refuses a banned member with the generic 403 and refresh revokes the
   session. M4 adds the hashed list and does not change the response.
6. **Refresh token reuse is strict (superseded on 2026-10-28 by the grace window below).** A refresh token that was already traded in signs the member out
   everywhere, with no grace window. A client that retries a refresh after a lost response will have to
   sign in again; this is the safe side for a stolen token. Revisit if the field shows many false hits.
7. **Exact T-24h counts as closed.** `isEligible` closes joining at the instant T-24h, the same as the
   lock, so the two never disagree. The tests cover one second before, exactly, and after.
8. **The start override is null in M2.** `isEligible` takes an operator start override, but the table
   and the admin write arrive in M3 (S15). Until then a date-only show is never eligible.
9. **The handle lock is a stub.** `PUT /me/handle` returns 409 `handle_locked` through
   `isInLockedGroup`, which returns false until the group tables exist in M3. The route and its test
   hook are in place.
10. **`FileLink.url` is a relative path or an absolute URL.** Disk and memory stores give a path on the API
    origin (`/api/app/v1/files/<key>?exp=&sig=`); S3 gives a presigned absolute URL. The store takes the
    signer as an injected `link` function so `src/utils` imports nothing from `src/app-api`.
11. **Photo upload takes raw bytes.** `PUT /me/photo` reads the request body as the image, with the
    `Content-Type` ignored and the bytes sniffed (JPEG, PNG, HEIC). A multipart form would need a parser
    that reads past the 10 MB cap before it can refuse.
12. **HEIC is sniffed and decoded by `Bun.Image`, and the decode could not be checked here.** I could not
    verify a HEIC decode on this Linux machine, so the tests cover the sniffer and the failure path (a
    file the decoder cannot read is 400 `unsupported_type`). A real HEIC upload is a check on the host
    (`docs/technical/plans/mobile-accounts.md`, needs owner). A member whose phone sends HEIC and fails is told to
    try a JPEG or PNG.
13. **Staging and development fill a missing secret with a random one for the run.** The server lists
    the names in `ephemeral` and logs them. Sessions end at a restart. Production refuses to start
    instead.
14. **S20: `FAKE_UNDELIVERABLE_PHONES`.** The plan asks for one number the fake sender marks
    `undeliverable`. It is an environment list so any environment can name its own; the seed prints it.
15. **S20: five seeded states wait for M3.** Waiting, grouped before the reveal, meet card live, group
    of 3 and done need plan and group tables. They are seeded as matchable members with their numbers
    reserved, and the seed file says where M3 adds the rows. The recording push sender belongs with the
    push work (S11, M3), so staging uses no push sender yet.
16. **S20: the test token is generated per run.** `e2e/mobile-server.ts` makes a random
    `STAGING_TEST_TOKEN` at start and hands it to the test through the returned object. It is never
    written to a file.
17. **`/privacy` is not an exact-path route.** `exactPath` in `src/web/index.ts` declines a trailing
    slash and returned 404 for `/privacy/`; the page now answers both.

Evidence. Tests for each item: `test/auth.test.ts`, `test/appApi.test.ts`, `test/appProfile.test.ts`,
`test/eligibility.test.ts`, `test/objectStore.test.ts`, `test/seedStaging.test.ts`,
`test/privacyPage.test.ts`, `test/mobileServer.test.ts`.

Why. Each one is the smaller or safer choice that keeps the plan's behaviour for members. None adds a
paid service or a package.

## 2026-10-28: mobile scaffold; Uniwind kept, device checks pending

Decision. `apps/mobile` is scaffolded (F12 to F21) and Uniwind 1.12.2 on Tailwind 4.3.3 is the
styling layer. NativeWind stays the documented fallback and is not installed. The verdict holds
at bundle level only: no emulator, Mac or Maps key was available, so the device checks in
`docs/technical/plans/mobile-stack.md` (F8) are pending and the maps checks are not run.

Evidence. `bunx expo export` for android and ios succeeds with Uniwind; the bundle holds the token
variables, the dark-theme values and both fonts. A release export drops Storybook (7.7 MB to
4.2 MB). `bunx expo-doctor` passes 20 of 20. Jest, ESLint, Biome, the typecheck and the
dependency rules pass. An Android debug APK build (JDK 17, Android SDK 37, x86_64) was started and
the Gradle daemon disappeared in the Kotlin compile steps, so no APK exists. Android APK build
pending. The iOS build needs a Mac, so it waits for the `build-ios` job. Maestro `check-syntax`
passes on every flow. No CI job has run on a GitHub runner.

Why. Uniwind needs no Tailwind v3 pin and no second Tailwind in the repo. The only gap found is
that it has no Jest runtime: a unit test asserts the `className` prop, and the pixel check is the
Storybook and visual-diff job.

Deviations from the plan and choices made while scaffolding:

- Version age. The 14-day rule was waived for the scaffold with `--minimum-release-age=0` on each
  `bun add`. `bunfig.toml` is unchanged. Every package in `apps/mobile` has an exact pin.
- `expo` stays at 58.0.11 and `jest-expo` at 58.0.11, though SDK 58 now expects 58.0.20 and 58.0.12.
  `expo.install.exclude` lists those two so `expo-doctor` and `expo install --check` pass in CI.
  Remove it when Renovate bumps them.
- Fonts are embedded at build time through the `expo-font` plugin, so there is no splash wait on a
  font download and the e2e build needs no network.
- No color literal in `apps/mobile/src`. A Biome grit plugin (`lint/no-color-literals.grit`)
  enforces it; colors come from token classes or `useColors()`.
- Storybook is a route gated by the inlined `EXPO_PUBLIC_STORYBOOK`, so release bundles drop it.
  The check was done once with an export, not in CI.
- Config files import with `.ts` extensions (`config/variants.ts`), because `app.config.ts` is
  loaded by Node's type stripping before Metro runs.
- `preview` and `production` throw at config time without `EXPO_PUBLIC_API_URL` and
  `GOOGLE_MAPS_ANDROID_API_KEY`. `e2e` and `development` do not need the key.
- The router test is `src/router.test.tsx`, not under `src/app`, because Expo Router turns every
  file in `src/app` into a route.
- `.easignore` is at the repository root, because EAS archives from the git root in a monorepo.
- The copy lint is a Jest test (`src/copy/copy.test.ts`), not a Biome rule, because it reads a
  word list across all strings.
- F20 uses the Home placeholder story (`screens-home--placeholder`) as the only visual story, since
  the events list is an M2 screen. `visual-compare.sh` passes with a notice until a target has an
  accepted baseline; none could be made without an emulator.
- Device jobs are two matrix jobs, `android-device` and `ios-device`, whose run names are the four
  targets. `device-run.sh` runs the flows once, with no re-run inside the job (see the entry of
  2026-10-29 on the device job re-run).
- The iOS runner is `macos-26` instead of `macos-latest`, with the simulator runtime pinned to
  iOS 26.2, so a runner image change cannot move the baselines. actionlint does not know the
  `macos-26` label yet and reports it; the label is valid on GitHub.
- The Maestro CLI sha256 in `install-maestro.sh` was computed from the 2.11.0 download, because the
  release publishes no checksum file.
- `eas-cli` 26.0.0 is newer than 14 days and is run with `bunx` in `eas-update.yml` and
  `eas-build.yml`, not installed as a dependency. Both workflows are skipped while the repository
  variable `EAS_PROJECT_ID` is empty. (Changed on 2026-12-31: `bunx` fetched everything under it fresh, beside the token.)
- The `mobile` paths filter in `ci.yml` is wider than `apps/mobile/**`: it also matches `packages/**`,
  `src/**`, `e2e/**` and `data/**` (the e2e server serves the real API), `scripts/visual-*.ts`, the
  LFS config, `package.json`, the lockfile and `ci.yml`.
- The native cache key is the fingerprint taken before prebuild. A hit is repacked with
  `@expo/repack-app` 0.10.4 (`apps/mobile/ci/repack.sh`); a miss builds from scratch.
- Risk, not fixed. The root `prepare` script runs `lefthook install`, which may fail on an EAS build
  machine that has no `.git` or no lefthook. If the first EAS build fails there, guard `prepare`
  with a check for `.git`.

Caveats. The Maps checks, the first baseline accept and every account-dependent step are listed in
`docs/technical/plans/mobile-accounts.md` under "Needs owner" and "First CI run".

## 2026-10-28: first run of the mobile device jobs

Decision. The four device jobs failed on their first runner run, after the scaffold PR merged. Five fixes:

- The iOS jobs waited for the seeded server with `timeout`, which macOS runners do not have. The wait is now a bounded loop, and
  the Android jobs use the same loop.
- Maestro 2 refuses a `takeScreenshot` path outside its own output folder. Each capture now runs with a fresh
  `--test-output-dir`, and `device-run.sh` moves the shot to `$SHOT_DIR/<story>/<theme>-<text>.png`, so the baseline layout
  does not change.
- The runner's avdmanager has no `pixel_9_pro_xl` profile. `android-large` uses `pixel_7_pro`, the same large-phone class.
- On the iOS simulator, a custom-scheme link opens the system alert "Open in “Turnout (e2e)”?". `capture-story.yaml` taps
  Open when the alert is there.
- The cold `pixel_7_pro` emulator showed "Pixel Launcher isn't responding" over the app. `device-run.sh` sets
  `hide_error_dialogs`, and `launch.yaml` taps Wait if the dialog still shows.

Evidence. The failed run is https://github.com/rogdex24/turnout/actions/runs/40613582365. `android-small` passed both flows
before the screenshot step, so the app, the e2e build and the seeded server work on a device. The last two fixes come from
https://github.com/rogdex24/turnout/actions/runs/40617294502.

## 2026-10-28: M2 server, review round for PR 9

Decision. Eight review items, each fixed with a test. Where one changes a choice above or the plan, it
is listed here.

1. **Refresh reuse has a 30 second grace window** (`session.refreshGraceSeconds`). This replaces item 6
   of the 2026-10-27 entry. A refresh token that was traded in less than 30 seconds ago, whose
   replacement is still unused, is a retry after a lost response: it is answered by rotating the
   replacement, and no session is revoked. After the window, or once the replacement has been used,
   revoked or replaced, the old token is a replay and every session of the member is revoked. The app
   must single-flight refresh (one call at a time); `AGENTS.md` says so (A1).
2. **Photos have a 40 MP limit and a daily upload limit.** The pixel count comes from `metadata()`
   before the decode; more than `photoMaxPixels` (40,000,000) is 413 `file_too_large`. `PUT /me/photo`
   is limited to 10 per member per IST day (`rate.photoUploadPerMemberDay`), counted before the decode.
3. **The photo key is opaque:** `photos/<ulid>.jpg`, with no member id. This changes the key shape that
   item 10 of the 2026-10-27 entry implied; the file link stays signed and short-lived.
4. **The orphan sweep covers `photos/` only.** It skips keys that fail `isValidKey`, and the day marker
   is written after a pass that finished, so a failed pass is retried on the next tick. Ticket files
   join the prefix list when they exist (M3).
5. **`serve` requires `TURNOUT_ENV`,** and `STAGING_TEST_TOKEN` must be at least 32 characters outside
   production. Tests and tools that build the app without the CLI still default to development.
6. **Reviewer wrong tries are capped:** 20 a day per IST day (`otp.reviewerFailCapPerDay`). Past it,
   a verify for the store-review number answers `invalid_code` even with the right code, and the
   operator is alerted once an hour (`otp_reviewer_locked`). The reviewer still skips the per phone
   request limits (a reviewer must always get a code), which is why the verify side needs its own cap.
   The count is in `rate_bucket` under a keyed hash, so no phone is stored.
7. **Alerts never block a request and give up after 5 seconds.** `notify` records the alert and sends
   in the background with `AbortSignal.timeout(5000)`; a failure or timeout goes to the process log.
   The hourly repeat guard is unchanged and runs before the send.
8. **`createAppContext` refuses a fake sender when the environment is production,** with a
   `ConfigError`. The earlier test name claimed more than it checked and now says what it does.

Evidence. `test/auth.test.ts`, `test/appProfile.test.ts`, `test/objectStore.test.ts`,
`test/appHousekeeping.test.ts`, `test/appApi.test.ts`, `test/mobileServer.test.ts`.

Why. Each is the narrower or safer behaviour that the review asked for. None adds a package or a
paid service. Item 1 is the one real reversal of an earlier choice: strict reuse would have signed
members out whenever a response was lost on a bad network.

## 2026-10-28: M3 server, where the build differs from the plan or fills a gap

Context. The plan's section 4 M3 server tasks (S7 to S11, S15a, S19, S24) against the section 5
contract and the section 6 rules. Each item below is a choice the plan did not settle or a place
the build differs from it.

1. **Alerts that must fire once use `alert_sent`.** The handle alert, the no-cafe alerts and the
   other one-time operator alerts record a key in `alert_sent` with `INSERT OR IGNORE`, so a restart
   or a second ticker does not repeat them. Notices use their own unique `dedupe_key`.
2. **The `eligible_show` view holds no group rule.** It is `listable_event` with the operator's start
   time and the venue's point. `isEligible` runs over each row with the tunables and the clock, so the
   single 404 holds for a show past T-24h, free, not placed or unlisted. (Changed in the review round
   below; the first version baked the default tunables into the view.)
3. **A device is linked to the session that registered it.** `device.session_id` lets sign-out
   remove that device's token. `revokeAllSessions` deletes the member's devices, so a reuse of a
   refresh token also stops the pushes.
4. **A plan needs only a pending or approved handle.** A member with a pending handle can make a
   plan and send a ticket; the grouping pass skips anyone whose handle is not approved. A rejected
   or missing handle is `handle_required`.
5. **`plan_exists` carries `planId`,** so the app can open the plan it already has.
6. **`lock_lapsed` picks its reason from where the plan stopped.** A plan with no group at T-24h
   ends as `no_group`; the reason depends on the ticket and handle state at that moment, and the
   ticker writes the `no_group` notice once (`dedupe_key` `no_group:<plan>`).
7. **Never-pairs are stubbed until M4.** The grouping input has the field and the pass honors it; no
   code fills it yet.
8. **A ticket's `sha256` is of the original upload bytes,** with no re-encode, so the same file
   sent for two plans is flagged as a duplicate in the admin queue.
9. **A member who joins a group to refill it gets no notice to the existing members.** The size
   shown in the group response changes; nothing is pushed about it.
10. **A start-time change updates the plan and open-group snapshots** and is refused with 409
    `too_late` inside T-24h and `group_locked` once a group has locked.
11. **A withdrawn or called-off plan sets `group_id` to null,** so the plan stops pointing at a
    group the member can no longer see. The `group_member` row keeps `left_at`.
12. **The tick runs in a fixed order** (withdraw members who are gone, lock groups, lapse plans at
    T-24h, grouping per show, reveal, head-over notices, finish shows, operator alerts) and the lease
    is released after each pass (`finishLease`), not held across the 30 s gap, so a second process
    can take over.
13. **The pending-handle queue sorts by the earliest lock,** then by submit time.
14. **Test tickets are built in code,** not read from a binary fixture file.
15. **A member photo key is shared across groups.** The key is the profile's, so the same photo
    link serves every group the member is in; links are still signed and short lived.
16. **A ticket retry is idempotent.** Sending the same bytes again for a plan that already holds
    that file answers 200 with the same ticket instead of a duplicate row.
17. **`PUSH_SENDER` and `EXPO_ACCESS_TOKEN`.** `fake` or `expo`; production always uses `expo` and
    refuses `fake`. The token is optional. Push goes after the commit that made the notice.
18. **Housekeeping runs on each ticker pass** and each sweep is cheap and idempotent: expired OTP
    rows, sessions, rate buckets, `push_delivery` and notices past retention, `alert_sent` and
    `operator_action` past their windows. Ticket files due for deletion (T+24h) are dropped from the
    store by the ticker, and the row keeps no key or hash. The orphan sweep now covers `tickets/` as well as
    `photos/`.
19. **`POST /__test/clock` takes an optional `tick`,** so a staging test can move time and run the
    passes in one call.
20. **`ErrorExtra`.** `app-api/errors.ts` lets an error body carry one extra field the app needs
    next to `code` and `message` (for example `planId` on `plan_exists`).
21. **`POST /plans` answers 201** and `GET /shows/:publicId` returns only a live plan in `plan`.
22. **`/health` probes a write and reports the ticker's age,** so a stuck ticker is visible to the
    uptime check without a separate route.
23. **The app files route never serves `tickets/`.** A ticket file is for the operator only; the
    key is a 404 there whatever the signature.
24. **The admin opens ticket files and handle photos through its own signed routes.** The admin
    cannot import `app-api` (dependency rules), so `src/admin/files.ts` signs and checks 5 minute
    links with the same `FILE_LINK_SECRET` and opens the same store (`OBJECT_STORE`, `FILES_DIR` or
    `S3_*`). A signed GET skips the bearer token but keeps the loopback Host check. Images are inline;
    everything else is an attachment, with `nosniff` and a sandbox policy. With the secret unset or
    `memory`, no link is made and the queues still work. The handle photo link opens only a pending
    handle's photo.
25. **The admin ticket and handle decisions use a two click confirm,** and a reject needs one of the
    fixed reasons from the contract. A decision on something already decided, or past T-24h, shows
    the server's 409 message.
26. **Admin writes for tickets, handles, start times and cafes all go through `operator.ts`.** The
    `operator_action` row is written in the same transaction. `AGENTS.md` now says "from M3" where
    it said "from M4".

Evidence. `test/socialPlans.test.ts`, `test/socialTick.test.ts`, `test/appPlans.test.ts`,
`test/appTickets.test.ts`, `test/appGroups.test.ts`, `test/appNotices.test.ts`,
`test/appPush.test.ts`, `test/appTicker.test.ts`, `test/appHousekeeping.test.ts`,
`test/adminSocial.test.ts`, `test/appAuthz.test.ts`.

Why. Each fills a gap the plan left, or applies a layering rule (item 24) that the plan did not
foresee. None adds a package or a paid service.

## 2026-10-28: M3 server, review round for PR 13

Decision. A security review and a logic review of the M3 server each rated it medium risk. Each item
below is fixed with a test.

1. **Grouping looks at genders when it picks sizes.** It chose sizes first, so nine women and three
   men placed six people instead of twelve. New groups now try every split of the waiting people into
   groups of 4 to 6, largest total first, and keep the first split the caps allow. A property test
   compares the placed count with a brute force search on mixed pools of up to 14.
2. **Admin writes refuse another site.** The approve routes read no body, so a cross-site form POST to
   the loopback panel passed. Without a token, every write needs a same-origin `Origin` or
   `Sec-Fetch-Site`.
3. **A signed admin file link passes in token mode,** and the admin and app links sign different
   text, so one kind of link cannot be made from the other.
4. **The reveal closes** `revealCloseHours` (24) after the start; the group route then answers the
   single 404. `meetMinutesBefore` and `threadCloseHoursAfterStart` are tunables too.
5. **Name, gender and photo are locked while the member is in a group** (409 `profile_locked`, as for
   the handle), so the women-only rule and the photo review cannot be undone after placement.
6. **Ticket uploads count attempts first.** `rate.ticketAttemptPerMemberHour` (60) is taken before the
   body is read. The per-plan and per-day limits stay, so a retry of the same file is still free.
7. **Notices are claimed before they are pushed,** so two passes cannot push one notice twice.
8. **An operator alert is recorded as sent only after it went out,** and the handle alert is keyed by
   show, so a failed send is retried and two shows do not share one alert.
9. **`eligible_show` holds no group rule** (item 2 of the entry above).
10. **`createPlan` and `addTicket` take the write lock first** (an immediate transaction). Two requests
    for one show line up, and the one that loses answers `plan_exists` with the winner's `planId`.
11. **`/health` checks the write lock at most every 5 seconds,** and device registration is limited to
    20 an hour per member (`rate.deviceRegisterPerMemberHour`).

Evidence. `test/grouping.test.ts`, `test/groupingOptimal.test.ts`, `test/adminServer.test.ts`,
`test/adminSocial.test.ts`, `test/appGroups.test.ts`, `test/schedule.test.ts`, `test/appProfile.test.ts`,
`test/socialPlans.test.ts`, `test/socialPush.test.ts`, `test/socialTick.test.ts`,
`test/appTicker.test.ts`, `test/appNotices.test.ts`, `test/eligibleShow.test.ts`.

Why. Each is the narrower or safer behaviour the reviews asked for. None adds a package or a paid
service.

## 2026-10-28: M4 server, where the build differs from the plan or fills a gap

Context. The plan's section 4 M4 server tasks (S13, S14, S15 reports, bans and accounts, S17, S18, S19
complete, S25) against the section 5 contract and the section 6 rules. Each item below is a choice the
plan did not settle or a place the build differs from it.

Thread and feedback

1. **The never-pairs input is the `downvote` and `report` tables.** `neverPairsAmong` reads both, so a
   downvote or a report between two people keeps them out of one group. The M3 stub is gone.
2. **`revealClosesAt` is the feedback close, and `revealCloseHours` is removed.** The feedback window
   closes 72 hours after the morning after, and the group route's single 404 starts then, so the
   reveal and the feedback end together. Feedback gives 409 `outside_window` both before it opens and
   after it closes.
3. **The feedback close is tracked per group** in `feedback_close` and runs as its own ticker step, so
   met edges and the stop rule run once and a restart does not repeat them.
4. **The stop rule counts downvotes since the last operator reinstate,** and needs at least 3 distinct
   voters and 3 distinct shows. A stopped member keeps their account and sign-in, gets a `downvote_stop`
   ban row, has plans withdrawn and cannot plan again.
5. **Met edges include every checked-in member of the group,** whether or not they left it later. One
   downvote in a group means no edges for anyone there.
6. **`GET /me/blocked` returns `{blocked:[...]}`** with first name, show and date only.
7. **A retried `clientId` returns 200 and skips the rate limit,** for messages and for reports.
8. **Thread notices are throttled:** one per plan every 5 minutes, and only to a member who has been
   away for 10 minutes. A notice holds no message text and no name.
9. **Messages are deleted 30 days after the show,** unless a report on that group is still open.
10. **`messageListQuerySchema` is strict,** like every other query schema.

Reports, suspension and bans

11. **A report suspends the subject in one step** (status `suspended`, sessions revoked) and records
    the status they had before. A subject an operator already suspended records `suspended`, and a
    dismissal leaves that alone.
12. **A dismissal reinstates only if no other report about the subject is open.** After an upheld close,
    other open reports about the same person stay open for the operator to close.
13. **An operator reinstate is refused while any report is open.** Reinstating a stopped member removes
    the `downvote_stop` row and writes `member_reinstate`. A suspended member whose number is still
    listed as a stop goes back to stopped.
14. **Upheld means ban and erase.** The number is hashed into `ban_list` with `report_upheld`, and
    `eraseMember(..., 'ban')` nulls the phone and returns the file keys. On an already deleted subject
    the ban and erase are skipped.
15. **A report on a done group sets `left_at` on the subject's membership** and sends no loss notice.
16. **The woman-about-man contact rule is enforced in `closeReport`.** It throws `contact_required`
    until `contacted_reporter_at` is set; the admin answers 409 and tells the operator to contact first.
17. **Report alerts use their own keys:** `report_new:<id>`, `report_due_soon:<id>` and
    `report_overdue:<id>:<hour>`. The alert kind equals the key, so the notifier's once an hour per
    kind throttle does not swallow a different report's alert or the next hour's overdue alert, and the
    overdue alert reports the current hour only.
18. **Report rows are purged 1 year after they close.**
19. **The close note is stored on the report row only,** never in `operator_action`. The action holds
    the outcome and nothing else.
20. **`liftBan` writes an action with subject type `ban` and id `ban_list`,** and no number or hash.
21. **`operator_action` rows about a deleted member keep the tombstone id for 1 year.**

Deletion, location and auth

22. **A delete code shares the sign-in limits** and uses the same WhatsApp authentication template.
    It is refused with the generic `sign_in_unavailable` only for a number blocked by "I did not
    request this code" (`isPhoneBlocked`); it does not read the ban list, because a banned member's
    account is erased and has no session to ask with. A sign-in challenge cannot confirm a deletion
    (403 new error code `forbidden`); another member's is a 400.
23. **A self-deletion never writes the ban list.** Only a ban, an upheld report or a stop does.
24. **Files are deleted after the commit,** and the nightly `sweepFiles` retries any that failed.
25. **`requireMember` order:** token valid, session belongs to the member, banned or deleted gives 401,
    suspended gives 403 `account_suspended`, then a revoked session gives 401. A report revokes the
    suspended member's sessions, so the suspended check has to come before the revoked one (this
    reordered `auth.ts`).
26. **A suspended member can erase their own account, for as long as their access token lasts.**
    `DELETE /me` and `POST /me/delete-code` set `allowSuspended` on the route: `requireMember` lets a
    suspended member through and ignores the session the suspension revoked. Every other route is
    still 403. Their open report rows stay (`eraseMember` keeps reports). The window is the 15-minute
    access token: `/auth/otp/verify` still answers a suspended member 403, so once the token has
    expired they cannot sign in to delete. Put that remaining gap in front of whoever reviews the
    DPDP erasure duty; see `docs/technical/plans/mobile-accounts.md`.
    Together with item 23 this undoes a suspension: whoever deletes the account in those 15 minutes can sign in again with the same
    number as a new, active member. Known and kept (2026-12-31), because the published text says that a scrambled number is kept only
    after a ban. When the person must stay out, ban (`docs/technical/runbook.md`, Suspend or ban).

Admin

27. **The admin needs `BAN_PEPPER`** (the app's value) on its process. Without it the ban, lift,
    reinstate and close routes answer 503 and change nothing. It uses `DEFAULT_TUNABLES`.
28. **The admin deletes an erased account's files** through its own `AdminFiles` store. If the store is
    not configured the keys are left to the app's nightly sweep.
29. **The report queue and the account page show the member's phone number.** The operator has to contact
    the reporter, and the data map already lists the operator as a reader of `member.phone_e164`.
    No other screen shows one.
30. **"Failed notices" means** a push state of `stale`, `no_device` or `not_sent`, or a delivery
    that was refused. The list shows kind, state and error codes, with no text and no name.
31. **The admin lift accepts E.164 or an Indian mobile in the common formats** (spaces, dashes, 0 or 91
    in front) and answers 404 for a number that is not listed.

Evidence. `test/appThread.test.ts`, `test/feedback.test.ts`, `test/reports.test.ts`,
`test/deletion.test.ts`, `test/bans.test.ts`, `test/adminAccounts.test.ts`, `test/appAuthz.test.ts`,
`test/appTicker.test.ts`, `test/contract.test.ts`.

Why. Each is the narrower or safer behaviour. None adds a package or a paid service. Items 26 and 27 need
the owner (legal review and a secret on the admin host), so they are recorded as owner steps.

## 2026-10-28: M4 server, review round

Decision. A security review and a logic review of the M4 server each found items. Each is fixed with a
test, except where noted. The numbers match the review.

1. **The admin's `BAN_PEPPER` is checked against a fingerprint the app writes at start.** This was
   committed by another party (`2b09ce5`), not in this round.
2. **A suspended member can request a delete code and erase their own account** while their access
   token lasts (item 26 above). The gap that stays: `/auth/otp/verify` still answers a suspended member
   403, so after the 15-minute token they cannot sign in to delete. It is an owner question in
   `docs/technical/plans/mobile-accounts.md`, not closed here.
3. **Closing a report skips the contact rule when the reporter has deleted their account.** There is
   nobody to phone, so the rule would block the close for good. The admin shows "reporter deleted their
   account" in place of the contact step.
4. **"I did not request this code" for a delete code revokes the member's sessions,** as well as
   blocking the number, because someone else holding a session may have asked for it.
5. **A delete code is refused at `/auth/otp/verify`** (400 `invalid_code`), now with a test.
6. **Item 22 of the entry above says what it does:** a delete code is refused only for a number blocked
   by "I did not request this code", and it does not read the ban list.
7. **The `isPhoneBanned` comment** now says what it reads, and **8. the `AdminContext.write` comment**
   says which writes it covers. Both are comment changes only.
9. **A never-pair no longer keeps a group from forming.** `newGroups` searches in approval order for
   another set of people when the first cannot be placed, instead of giving up on that size. The whole
   call is capped at 60,000 steps (`SEARCH_STEPS`). Past the cap it forms no groups on that tick, and the
   people stay waiting for the next one. The review's idea of skipping the later approver would not find
   some placeable sets, so this is a backtracking search, not a skip.
10. **The stop rule also runs for suspended members, and the reinstate baseline is on the member row.**
    `member.stop_baseline_at` is set by an operator reinstate and cleared by erasure. The rule counts
    downvotes after it. The baseline used to be read from the `member_reinstate` action, which the
    one-year purge of `operator_action` deletes; keeping it on the member leaves that retention alone,
    and an old reinstate no longer lets downvotes from before it count again. A dismissal restores
    `stopped` when the number is still stop-listed.
11. **A thread message gets an id above the group's newest.** The id was `ulid(now)` with `now` read before
    the body arrived, so a slow post could be stored behind a cursor a reader already held, and the reader
    skipped it. `postMessage` now takes `ulidAfter(newest id in the group, now)` inside its immediate
    transaction. The cursor is still the id, so the contract is unchanged.
12. **`notice(plan_id, kind, created_at)` has an index,** so the thread notice throttle looks up a plan's
    recent notices instead of scanning the table. A test reads the query plan.

Owner questions, unchanged by this round:

- The stop rule counts distinct voters and distinct shows separately (at least 3 of each). Whether
  that is the intended reading of "3 people, 3 shows" is for the owner to say.
- A report's never-pair is read from the report row, so it ends when the one-year report purge deletes
  the row (item 18 above). Whether it should last longer is for the owner to say.
- Deleting an account deletes the downvotes the member gave or got. If that happens before the feedback
  close, those downvotes never reach the stop rule or the met-edge check. Whether the mark should
  survive until the close is for the owner to say.

Evidence. `test/deletion.test.ts`, `test/appAuthz.test.ts`, `test/reports.test.ts`,
`test/whatsappWebhook.test.ts`, `test/neverPairs.test.ts`, `test/feedback.test.ts`,
`test/appThread.test.ts`, `test/ulid.test.ts`.

Why. Each is the narrower or safer behaviour the reviews asked for. None adds a package or a paid
service.

## 2026-10-28: M2 app (A1 to A10), where the build differs from the plan or fills a gap

- `onboardingStep()` returns a fourth step, `sign_in`, between the notice and the profile, so a signed-out phone that has accepted the
  notice is held on the phone screens and cannot reach the app.
- Signed out, the notice is "accepted" when the stored version equals `NOTICE_VERSION`. Signed in, it is `me.consent.current`.
  Signing out clears the stored notice (the welcome flag stays), so the next person on the phone sees the notice.
- The route guards are two levels of `Stack.Protected`: `(onboarding)` against `(app)` at the root, and one guard per step inside
  `(onboarding)`. `(onboarding)/index.tsx` redirects `/` to the open step, because with no `/` route in that group a cold start
  lands on `+not-found`.
- The root layout keeps the splash up until the session, the disk cache and `/me` have answered, then keeps the last known step while
  `/me` refetches, so a screen is never shown and then replaced. A first `/me` that fails for lack of a network ends as a retry
  screen (the query is paused, not errored, so the gate treats a paused first load as failed). The retry marks the network as up
  before it fetches, because the last failure marked it down and the query would stay paused.
- Native tabs use SF Symbols and Material icons, not Phosphor (spec line 60 names Phosphor). `expo-router/native-tabs` draws the
  platform icons itself and cannot take a React component.
- `openPrefs` and `openCacheStore` live in `mmkvStore.ts`, because `react-native-mmkv` does not load in Jest and the other modules
  must.
- `me` is part of the encrypted disk cache so a start without a network still routes. The cache key is 24 random bytes held in the
  secure store as 32 base64 characters (an AES-256 key for MMKV).
- There is no `netinfo` package in the plan, so connectivity follows request outcomes: a call that gets no answer is offline, any
  answer is online.
- The OTP response has no `resendAfter` field in the contract, so the resend wait is a fixed 30 seconds, extended by `Retry-After`
  on a 429.
- The areas tool response has no contract schema, so the schema is local to the app (`/tools/list_areas`).
- The persister stamps the cache buster on every write. `PersistQueryClientProvider` reads its options only when it mounts, so a
  buster that changes with sign-in could not be passed as an option.
- Jest maps `./x.js` to `./x` because the contract package imports its own files with the `.js` suffix.
- `src/router.test.tsx` mocks `@/providers/boot` and the splash module and uses in-memory stores (`createTestApp`), because MMKV and
  the native splash do not load in Jest. The test still runs the real session, API client, query client, gates and route tree.
- The poster placeholder uses the music tone for categories that have no tone of their own.
- Sheet is a React Native `Modal` with a drag-free layout, not `@gorhom/bottom-sheet`, because that library needs a native gesture
  setup that cannot be checked without a device. The dependency stays listed for later.
- The story files type their `meta` as plain `Meta` and pass `args` explicitly, because the typed helper rejects components with
  required props.
- A1 acceptance "system back on every pushed screen" is covered by the router test on the pushed screens that exist. The sign-in to
  code and Home to Show cases are added with A5 and A8. The Android back gesture itself needs a device.
- Welcome (A4): the board only draws card 1, so the copy for cards 2 and 3 is written here (`src/copy/welcome.ts`) and the trust line
  is on every card. The wordmark diamond is left out of the hero; the wordmark is text only.
- `TextButton` is a new primitive for the borderless Skip, Next-as-text and Send again actions. The design uses it on four screens,
  so it lives in `src/ui/primitives` with stories, not as a one-off style.
- `Matrix` has a `framed` option that gives its content the window height, so full-screen stories (Welcome, sign-in) lay out as on a
  device.
- `jest.setup.ts` mocks `react-native-safe-area-context` with the library's own Jest mock, so any screen that reads insets renders in
  a test without a provider.
- WhatsApp one-tap (A5) uses Meta's `whatsapp-otp-android-sdk` 0.2.0, not 1.0.0. The 0.2.0 line gives the handshake id back through
  `processOtpCode`, so the app can drop a code that belongs to an earlier send. The module is a local Expo module in
  `apps/mobile/modules/whatsapp-otp` with a plain JavaScript config plugin (Expo loads plugins with no build step). Its Kotlin code
  could not be compiled or run here, so one-tap on a real phone is partial.
- On iOS and in the e2e build the module is a stub. The stub reports WhatsApp as installed in the e2e build, and `null` (maybe) on iOS,
  which the screens treat as "maybe installed". The e2e codes come from the `__test/otp` route.
- `expo-clipboard` 58.0.3 is added for the Paste action on the code screen.
- Jest `roots` now include `modules`, so the config plugin test runs under `bun run check`.
- The code screen's "Not there yet?" and the resend wait are two clocks: the prompt shows 60 seconds after the send, or when the
  resend wait ends if that is later, and Send again stays off until the resend wait ends.
- The sign-in screens (A5) share one `SignInFlowProvider` in the `(onboarding)` layout: the typed number, and the code that was sent
  (phone, challenge id, send time, when Send again opens). The code route sends a cold start back to the phone step, since there is
  no challenge to enter. The phone step has no back button, because nothing sits before it in the sign-in step.
- Sign-in polls `GET /auth/otp/:id` every 3 seconds from second 3 to second 117 (39 asks), then stops. `undeliverable` swaps the
  boxes for the "not on WhatsApp" note with Change number only; `failed` says the code did not arrive and opens Send again early.
- The same refusal sentence shows for any 403 on send or verify, so the screen never says why a number was turned away.
- `BackBar` (a back arrow row) and the `icon` and `disabled` props on `TextButton` are new for the code screen; `allowSeedNumbers`
  (`src/api/variant.ts`) lets the development and e2e builds type a full +1 202 555 01xx seed number, the production build never does.
- Maestro `otp-errors.yaml` waits out the 30 second resend wait, so it takes about a minute. CI passes the server's token to the
  flows as `TEST_TOKEN`, read from the seeded server's log and masked.
- Notice (A6) is a full screen, which the board left open between a full screen and a sheet. It shows the bundled notice paragraphs
  and takes the grievance officer's block from `/config`. Agree stays off until those details are on the screen, so nobody agrees
  to a notice with its contact missing, and a failed load offers Try again. Signed out, agreeing stores the version on the phone;
  signed in (the notice moved), it calls `POST /me/consent` and writes the new consent into the cached `me`, so the router moves on.
- Profile photo (A6): no camera option and no media-library permission. The system photo picker needs none, and the
  `expo-image-picker` plugin blocks the camera and microphone permissions. The picture is always drawn again at 1080 px on its long
  side and saved as a new JPEG on the phone, which drops EXIF and GPS; the server draws it once more. That the saved file really
  carries no EXIF is device-only, so that acceptance line is partial (the helper's calls are covered by a Jest test).
- Saving the profile is a stateless sequence: profile, then photo, then handle (a new photo sends an approved handle back to review,
  so the handle goes last). The cached `me` is updated after each call, so a retry sends only what is left, and a handle the
  account already holds is not sent again, since that would put an approved handle back in the queue.
- A server refusal shows next to its own field: `unsupported_type` and `file_too_large` under the photo, `handle_locked` and the
  daily limit under the handle, a refused profile under the first name or the women-only switch. Offline, rate limits and server
  faults with no field say so above Save.
- The women-only switch is shown only for women and non-binary people, with the system `Switch` coloured from the tokens, and it is
  cleared (and never sent) when the gender becomes man. `PersonAvatar` gets a 96 dp `lg` size for the profile photo.
- The Maestro onboarding flow stops at the photo: the system picker is not scripted, so the photo path is covered by Jest tests only.

## A7 Home (M2)

- The Home title is "Shows coming up" with no date range. The board's "Shows this week" would be wrong whenever the list holds more
  or fewer than a week of shows, since the server pages by start time and not by week. The city label under the wordmark is static
  and not a button: Hyderabad is the only city in v1, so there is nothing to choose.
- The featured card leaves out the date block on the poster. The stub under the tear line already carries the day and time
  ("Sat 7:00 PM") in text that scales, and a second copy on the picture added noise. Cards show no count of people, as the plan says.
- `image_url` is null for every show today, so the flat category-tone poster is what ships. The photo poster path is already in
  `Poster` and takes over once a show has an image.
- The plan bar sits in the flow under the list (a flex column), not absolutely positioned over it. The list is then inset above
  it without measuring anything, and it stays on top of the tab bar. There is no plan data until the plans arrive in M3, so
  `HomeScreen` passes `plan={null}` and the bar is built and tested with props only (stories: Finding, Settled, LongTitle).
- The handle check strip (A29) was built here, early, because Home is where it shows. It is the strip only: pending says the profile
  is being checked, rejected gives a sentence per reject reason and Change handle opens the existing profile form at
  `settings/profile`. There is no `settings/social` route in this build. `useMe` polls every 60 seconds while the handle is
  pending, so the strip goes away on its own when the review finishes.
- The area list schema lives in `src/api/shows.ts`, not in the contract package: `/tools/list_areas` is a web tool route, not part of
  the app API contract. Areas with no shows are hidden from the pills so no pill leads to an empty list.
- `useNow` moved from `screens/signin` to `providers`, since Home and the sign-in code step both read the clock.
- Jest now compiles `@shopify/flash-list` (it ships ES modules) and loads the library's own `jestSetup`, which fixes the measured
  window. FlashList's loaded timer fires outside `act` in a few Home tests and prints a warning; the tests pass and the warning is
  the library's own timer.
- Maestro `browse.yaml` uses the seeded members 0104 (approved handle), 0102 (pending) and 0103 (rejected). It is written for CI and
  has not run on a device. The visual capture story moved from `screens-home--placeholder` to `screens-home--loaded`.

## 2026-10-28: Expo patch pins follow the SDK, Metro resolves the contract's `.js` imports

`mobile-health` failed on PR 15 because Expo published new SDK 58 patches the same day, and
`expo install --check` compares against what Expo expects now. Thirteen modules in
`apps/mobile/package.json` moved to the expected patch, still pinned exactly, with the 14-day rule
waived as for the scaffold. `expo` and `jest-expo` stay excluded.

`build-android` and `build-ios` failed because Metro could not resolve `./category.js` from
`packages/contract/events.ts`. The contract imports its siblings with a `.js` suffix, which tsc and
Bun map to the `.ts` file and Metro does not. `apps/mobile/metro.config.js` now retries a relative
`.js` import from inside `packages/contract` without the suffix. Everything else resolves as before.

Why. A patch release inside the SDK is what Expo tests against, and holding the old pin leaves CI
red until Renovate's 14-day window passes. The resolver keeps the contract valid ESM for the server
without a build step for the app.

The module patches also need the matching native core. With `expo` held at 58.0.11, iOS crashed at
launch on a missing `ExpoModulesJSI` symbol, so `expo` moved to 58.0.21 too and left
`expo.install.exclude`, so `expo install --check` now flags `expo` when it falls behind its modules.
Only `jest-expo` stays excluded. The onboarding flow now matches the step count as the end of the
card's label (`.*1 of 3`), because Maestro compares `assertVisible` text with the whole label.

`expo-modules-jsi` 58.0.21 does not compile under Xcode 26.2 (Swift 6.2): `withEncodedValue` in
`JavaScriptObject.swift` captures a `nonisolated(unsafe) let` in an isolated closure, and the compiler
reports "sending 'slot' risks causing data races". The package's own `UncheckedSendable` comment
says to wrap such a capture, so `patches/expo-modules-jsi@58.0.21.patch` (a `bun patch`) wraps the
slot and changes nothing else. Drop the patch when a newer `expo-modules-jsi` compiles; the pin in the
patch name makes `bun install` fail loudly if the version moves under it.

## 2026-10-31: Expo SDK 58 patches of 2026-10-31

`mobile-health` failed in device run 41193468137 because Expo published new SDK 58 patches that
morning. `expo` (58.0.22), `expo-build-properties`, `expo-dev-client`, `expo-router`,
`expo-updates` and `react-native-screens` moved to the expected patch, pinned exactly, with the
14-day rule waived as in the 2026-10-28 entry. `expo-modules-core` 58.0.29 still resolves
`expo-modules-jsi` 58.0.21, so `patches/expo-modules-jsi@58.0.21.patch` still applies.

## 2026-10-28: M2 app, A8 to A10

- A8 Show screen. The Go button is built, but the go route is M3, so `EXPO_PUBLIC_GROUPS_ENABLED` (read by `groupsEnabled()` in
  `src/api/features.ts`) decides what it does. Off, which is the default, Go opens a Coming soon sheet. The show shows no "looking"
  count while the server sends none: `lookingCount` is null and the line is hidden, not set to zero. `lookingLine` lives in
  `screens/show`, not in `model`, because it builds copy, and it uses `groupIndian` from `model/showTime` (now exported). How it
  works uses generic copy that holds for every show. The Buy button's icon sits after the label. The marquee bulbs are static, so
  nothing runs under Reduce Motion.
- A9 Sentry and PostHog. Consent is off by default, stored as the `analyticsConsent` pref ("1" or absent), and there is no switch for
  it yet: "Share usage data" is built with Settings. Nothing is built, loaded or sent before consent, and without a build key
  (`EXPO_PUBLIC_SENTRY_DSN`, `EXPO_PUBLIC_POSTHOG_KEY`, `EXPO_PUBLIC_POSTHOG_HOST`) the whole module does nothing. Both SDKs are
  loaded with `require` after consent, so a build without consent never runs their code. Turning consent off calls PostHog `optOut`
  and closes Sentry.
- PostHog uses memory persistence, so its id is new on each launch and nothing about a device is kept. Session replay,
  autocapture of screens and geo lookup are off. Events go through a registry (`analytics/events.ts`): five events with fixed keys,
  strings scrubbed, and any call with a location, handle or person key (lat, area, city, handle, phone, email, name and the like,
  also inside nested objects) is dropped whole. Sentry gets no user, no request body or headers, no replay, no screenshot, no
  traces, and every message, breadcrumb and `extra` value is scrubbed of URLs (query, fragment and long token segments), emails,
  Bearer tokens and phone numbers.
- Telemetry starts after a frame and a zero timeout, not `InteractionManager`, which this React Native version no longer has.
- A10 App links. The https host is a build variable, `APP_LINKS_HOST` (`go.<domain>`), because the domain is not decided. It is set
  for the production variant only: `assetlinks.json` names the production package, so development, e2e and preview builds never
  claim the host. With it unset there is no intent filter and links work through the custom scheme only, which is what the Maestro
  flow uses. There is no iOS `associatedDomains` (the plan says so, citing Apple TN3155), so the AASA route is a stub: a 404 until `APP_LINKS_IOS_APP_IDS` is set.
- Every link goes through `redirectSystemPath` (`src/api/nativeIntent.ts`, re-exported by `src/app/+native-intent.tsx` because
  dependency-cruiser allows nothing to import a route). The list is short: a show (`/e/<id>` on the host, `show/<id>` or `e/<id>` on
  the scheme), its `/go`, Home, and, in the app's own scheme only, Storybook with a plain story id (the visual capture flow needs
  it) and the dev client launcher in a development build. Anything else opens Home. `/go` opens the show while groups are off. A path
  the router already holds (`/show/<id>`) is accepted too and gets the same checks, because the router test harness and some
  platforms hand paths back through the same function.
- The Android filter uses `pathPrefix: "/e/"`, so a `.ics` link on the go host also opens the app, and the app sends it Home. The
  filter cannot express "no suffix", and the website serves the file when the app is not installed.
- `assetlinks.json` is served only when both `APP_LINKS_ANDROID_PACKAGE` and one fingerprint are set, and is a 404 otherwise. A
  fingerprint is normalised to upper-case colon form, and an entry that is not a SHA-256 is dropped without failing the start, so
  one typo does not hide the others. The one change in `src/cli.ts` reads the env and passes it to `siteResponse`.
- `adb shell pm get-app-links` cannot be checked here: it needs the DNS host and the Play signing key. That step is listed in
  `docs/technical/plans/mobile-accounts.md` as needs owner.
- Review round. A console breadcrumb keeps only its `logger`: what the app logged never goes to Sentry, even scrubbed. The
  scrubber now walks nested arrays and objects in breadcrumb data and `extra`. `serve` warns when an `APP_LINKS_*` value is set
  but dropped, and an iOS app id needs a 10-character team id. The Show screen's price and step numerals use the
  `display-numeral` face through `displayFaceStyle`, not raw sizes. `EXPO_PUBLIC_GROUPS_ENABLED` stays off until the A11 go route.

## 2026-10-28: second run of the mobile device jobs

- Android. Uniwind 1.12.2 styles react-native's own components only. `className` on the safe-area-context `SafeAreaView` was
  dropped without an error, so the notice screen lost `flex-1`, its ScrollView collapsed and Maestro saw only the button.
  `src/ui/primitives/SafeAreaView.tsx` wraps it once with `withUniwind`, as the Uniwind docs show, and a Biome
  `noRestrictedImports` override in `apps/mobile/src` refuses the bare import.
- iOS. The simulator build was unsigned (`CODE_SIGNING_ALLOWED=NO`), so the binary had no `application-identifier`
  entitlement, the simulator keychain answered expo-secure-store with -34018 and the app opened on the start-failed screen.
  `ci/build-ios.sh` now signs to run locally (`CODE_SIGN_IDENTITY=-`, no team) and logs the entitlements. The native cache key
  gains `signed` so the unsigned cached build is not repacked again.

## 2026-10-28: M3 app (A11, A12, A13, A29), where the build differs from the plan or fills a gap

No package was added. The server API and the contract schemas are used as they are.

Plan page and Plans tab (A13)

1. **No member name, photo or cafe is drawn on the plan page at any time.** The page shows counts and times from `groupFacts`
   (the others in the group, the reveal time, the size). Names live on the meet card (A15). `PlanScreen.test.tsx` checks that no
   member name is on the page before T-3h, and `loop-group.yaml` checks it on a device.
2. **"No group yet" uses the show's `lookingCount`.** The contract has no `waitingCount`, so the finding card reads `lookingCount`
   from GET /shows/:publicId and leaves the number out when it is unknown.
3. **The reveal numeral is the others in the group** (`othersCount(size)`), with "plus you" after it. The size-3 note comes from
   `belowPlan` and is hidden when `belowPlan` is null. The reveal time falls back to `revealFor(show.startsAt)` before the group
   query answers.
4. **The "How matching works" row is left out** because its destination does not exist yet. The Group chat row and the Ticket row
   are information only; the thread is A19's.
5. **The thumb and the Home bar use the category "other"**, since a plan carries no category.
6. **Open meet card pushes `/groups/[groupId]/meet`**, A15's route. The plan page reads the meet card's group query from
   `api/groups.ts` (the merge kept that one). Both `plans` and `group` are on disk, so offline the page shows the last group.
7. **Cancel is a transparent modal with the Sheet inside**, like Go. A 409 `plan_closed` refetches the plan and closes the sheet.
8. **The "group confirmed" moment is played once per plan**, tracked in prefs (`confirmedPlayed`).
9. **The Plans tab badge counts plans that need the person** (add a ticket, send another ticket, open the meet card). The Home
   bar prefers such a plan over one that is only waiting. `GET /plans` feeds the bar.

Go, ticket and handle (A11, A12, A29)

10. **The Go sheet is a transparent modal route** (`show/[publicId]/go.tsx`) with the Sheet inside, so the show stays behind the
    scrim. `Sheet` actions gained `loading` and `testID`. "Go explained" and "ticket asked" are prefs, so the first-time line and
    the notification ask show once.
11. **The ticket page has a Send step after picking**, so a person sees the screenshot before it goes. A PDF is allowed through
    the document picker only for `screenshot_or_pdf` (what the server accepts); BookMyShow is a screenshot. The reject-reason copy is
    original.
12. **The notification pre-ask only asks for permission.** Registering the token is A14's.
13. **The handle strip is announced on iOS only** (`AccessibilityInfo.announceForAccessibility`); Android reads the live region.
    `Field` gained an `inputRef` prop so Change handle can focus the field. Settings, Instagram or LinkedIn is Board B4.1.
14. **`router.test.tsx` scripts `GET /plans` by default**, because Home now reads it for the bar.

Maestro and the e2e server

15. **The seven flows (`loop-join`, `ticket-rejected`, `loop-group`, `loop-no-group`, `group-shrinks`, `cancel`, `profile-check`)
    have not run on a device.** No emulator or simulator is available where they were written, so they are checked only for valid
    YAML, for the ids and words in the app's own tests, and for the server calls they make (below).
16. **An operator sidecar, `e2e/mobile-operator.ts`, starts with `e2e/mobile-server.ts`** on the port after it. A flow cannot open
    the admin app or sign in as the other members of a show, so the sidecar answers handles and tickets, sends a ticket for a member,
    fills a show with members who have accepted tickets (then runs one grouping pass, since the server runs with `--no-ticker`),
    and makes a member leave. It uses the server's own functions, the same `x-staging-test-token`, and the server's clock.
    `test/mobileServer.test.ts` drives it against a real server: ticket sent, turned down, accepted, a group of four, the clock
    moved past T-24h, and a leaver after the lock leaving three.
17. **Ticket upload through the system picker is not covered by Maestro.** The sidecar sends the ticket; the upload path is
    covered by the component tests.
18. **The e2e build turns groups on** (`EXPO_PUBLIC_GROUPS_ENABLED=1` in `ci/env.sh` and the `e2e` profile). `browse.yaml` now
    opens the Go sheet and closes it with Not now where it used to expect Coming soon.
19. **The plan flows wait up to 80 seconds** for a change the operator made, because the plan page and Home ask once a minute.
    The last two flows move the server's clock, so `config.yaml` runs them last.

Why. Each keeps what the plan promises (no names before T-3h, no guilt copy, no step that is not needed) and fills the gaps the
contract and the server left, without a new package or a paid service.

## 2026-10-28: M3 app, A14 to A16 (push, meet card, web link)

Where the build differs from the plan or fills a gap.

1. **The push routing hook is in `src/providers`,** not `src/app`, because `routes-are-entry` forbids route files from holding logic. The route files stay thin.
2. **An e2e-only link, `turnout-e2e://push?kind=..&noticeId=..&planId=..`,** stands in for a tap on a push, because a real push needs a Play-signed build and a Firebase key. The link filter lets it through in the e2e variant only; any other build goes Home.
3. **The thread kind opens the plan** (Home when there is no plan); the thread screen is M4. The meet card kinds open `/groups/<groupId>/meet`. The morning-after kind now opens `/groups/<groupId>/after` (A20, below), and the plan when the notice names no group.
4. **The push permission is asked only after the person has a plan.** A12 can call `registerDevice` with `mayAsk` when it lands.
5. **iOS skips registration** (GET /config says push is off) and `enableRemoteNotifications` is false for iOS in `app.config.ts`.
6. **No notification icon asset is in the repo.** The owner adds a 96x96 white-on-transparent icon.
7. **The persisted query prefixes include `["group"]`,** so the meet card opens offline with the last cafe and members.
8. **The venue pin comes from the show, not the group.** GET /groups/:id has the cafe's pin but not the venue's, so the card finds the plan that holds the group in GET /plans, then reads the public show for the venue. That is kept on disk as `["group", id, "context"]` and also supplies the plan id for Leave. Suggested for the server: add the venue's `lat` and `lng` to the revealed group answer, which removes two requests.
9. **The phone's clock decides** when "I'm here" is on (T-90m to T+60m) and when the location watch runs. The server clock test hook does not move the phone, so `loop-meet.yaml` says the phone's clock has to be aligned.
10. **The check-in is retried only after a bad connection or a busy server.** A refusal (409 outside the window) does not change on a second try, so `registerReplayable` takes a retry rule and the check-in passes `retryTransient`.
11. **No cafe photo,** because the API has none. The Report and group chat cards of the design are left out: they are M4.
12. **The static map is not to scale.** It is two token-coloured pins on a plain card, for builds with no map. `showsRealMap`: the e2e variant never has the map; iOS draws Apple Maps and needs no key; Android needs `GOOGLE_MAPS_ANDROID_API_KEY` (`extra.hasMapsKey` is true when it is set).
13. **Safety has two rows:** Call 112 and Leave this plan. Leave opens `/plans/<planId>/cancel`, which `app-m3-plans` builds.
14. **A16: the website reads `APP_LINKS_HOST` and `PLAY_STORE_URL`.** With no host there is no "Go with a group" link. Until the Play URL is set the fallback page shows "The app is in testing on Android" with a contact link, and the Play badge is a text button. `/e/<id>/go` is served by the site itself. `SiteOptions.supportEmail` feeds "Contact us".
15. **`router.test.tsx` scripts GET /config and GET /plans by default,** because the signed-in layout now reads both.
16. **`loop-meet.yaml` is tagged `needs-group-seed` and excluded in `config.yaml`,** because the seed has no plan and group rows for the `meet_card_live` member yet. Neither Maestro flow has run on a device.

Evidence. `src/model/walk.test.ts`, `meetWindow.test.ts`, `meetCard.test.ts`, `src/api/groups.test.ts`, `notifications.test.ts`, `src/providers/useMeetLocation.test.tsx`, `useNotificationRouting.test.tsx`, `src/screens/meet/*.test.tsx`, `test/appLinks.test.ts`, and the Playwright cases in `e2e/`.

## 2026-10-29: M4 app, A19 and A21 (group chat, report)

Where the build differs from the plan or fills a gap.

1. **The chat is kept on disk as its newest 50 messages,** with an `incomplete` flag. A phone that reopens from disk shows them at once and then loads the whole thread, because the cursor (the last message id) cannot be trusted to continue a trimmed list.
2. **The cursor is the last message id.** The screen polls every 5 seconds only while it is focused, the thread is open, and the server has not answered 404. It stops on a read-only thread and when the app is in the background: TanStack's `focusManager` follows `AppState` (`useAppFocus`, called once in `AppProviders`), because the library's own focus signal is the browser's and never fires in React Native.
3. **A person's own messages that have not arrived come from the mutation cache,** through `useMutationState`, not from a second list. Sending, queued (paused offline) and failed show under the line. The list is de-duplicated by `clientId`, and a sent message hides the earlier failed tries of the same one.
4. **A send waits for the thread to reload instead of writing the POST result into it.** One path writes to the cache, so a poll that lands in between cannot show a message twice or out of order. The person's own entry (sending, queued or failed) is also left out of the list as soon as the list holds a message from the person (`isYou`) with the same text and a `createdAt` at or after the moment the send began (`sentAt`). That covers the gap between the thread being read and the send being marked done, and a send whose answer was lost, so a message is never drawn twice. The same words sent twice still show twice, because the older stored copy is before `sentAt`. The contract is unchanged: the match is on text and time, not on `clientId`, which the list does not carry.
5. **Report on a message opens a bottom sheet,** not the design's inline menu, so the target is large and works the same on both platforms.
6. **`no_group` is learned from the server's 404 on the messages, and only from that.** A `no_group` plan has no group, so the app cannot tell from the plans list that a group was called off. A messages 404 with nothing held means the chat has closed; a messages 404 with messages held keeps them readable and read-only. A 404 on the group does not close the chat: the group gives the title and the photos only, so with no group the screen still reads the messages, shows a plain title ("Group chat") and no photos, and lets the server's answer decide. The screen reads no plans for this.
7. **No auto-linking.** A message is a plain `Text` with no data detectors, so an address in it is not tappable.
8. **A report's text is the reason's label, then the details.** The body is `reportBody(reason, details)`, with the details capped at 1800 characters so the whole stays inside the contract's limit.
9. **A report's `messageId` goes only with the person it came from.** If the person picks someone else on the form, the message is left out.
10. **`useBlockCapture` takes no arguments and is called in the route file, once per screen.** Each call makes its own key (`useId`) for `preventScreenCaptureAsync` and `allowScreenCaptureAsync`, because the library keeps capture blocked until every key has been allowed. A single shared key would let the first screen to close (the report form, pushed over the after screen) allow capture under a screen that is still showing faces. The thread, after and report routes all call it. It does nothing when `EXPO_PUBLIC_ALLOW_CAPTURE` is 1 (the e2e build). `useHoldThreadPushes` takes `null` for a route with no group.
11. **`thread_message` now opens the chat** (`/groups/<groupId>/thread`). `morning_after` opens the after screen (`/groups/<groupId>/after`, A20 item 9), and the plan when the notice names no group.
12. **The meet card has a Group chat row, and the Safety sheet has Report someone** after Call 112 and before Leave this plan.
13. **The composer and the report form check the contract before they send.** `postMessageRequestSchema` and `createReportRequestSchema` run on the phone first. A message or report they refuse (HTML in a message, text past `MESSAGE_MAX_CHARS` or `REPORT_MAX_CHARS`, which a paste can still bring past a field's `maxLength`) is not sent and not saved to be replayed. The words stay in the box and a line under it says why. The box's own limit comes from the contract (`MESSAGE_MAX_CHARS`, and `DETAILS_MAX_CHARS`, which is `REPORT_MAX_CHARS` less room for the reason's label), not a number typed again in the view. The message page size (`MESSAGE_PAGE`) is exported from the contract the same way, and the route and the app both import it.
14. **A 4xx on a send is final.** A refusal other than "sign in again" and "slow down" (403, 404, 422: the chat closed, the person is not in it, the text was refused) will get the same answer again, so the entry says "Couldn't send this message." and cannot be tapped to send again. A 5xx, an offline phone and a 429 stay "Didn't send. Tap to try again.".
15. **A report that is paused offline is kept on disk with its body,** so it can be sent when the phone is back online, even after a restart. This is a deliberate choice: the report is the one thing the person must not lose, and the body is what they wrote to the team, not a face or a name. It is removed from the queue when it is sent, and sign-out and account deletion clear it with the rest of the cache (A22 item 1).
16. **The operator sidecar has a `say` route,** so a flow can make another member of a group write. `thread.yaml` and `report.yaml` are tagged `needs-group-seed` like `loop-meet.yaml` and have not run on a device.

Evidence. `src/model/thread.test.ts`, `report.test.ts`, `src/api/persister.test.ts`, `src/screens/thread/ThreadScreen.test.tsx`, `src/screens/report/ReportScreen.test.tsx`, `src/screens/meet/*.test.tsx`, `src/ui/useBlockCapture.test.tsx`, `src/providers/useAppFocus.test.tsx`, `test/mobileServer.test.ts` (the `say` route).

## 2026-10-29: M4 app, A20 (after the show)

Where the build differs from the plan or fills a gap.

1. **The after screen has its own query key, `["after", groupId]`, and it is not on disk.** It holds faces, so it is left out of `PERSISTED_PREFIXES`, is read again after five minutes (`staleTime`) and is dropped from memory five minutes after the last screen using it has gone (`gcTime`, `AFTER_GC_MS`). The report form (A21) reads its people from this query too, not from the meet card's copy on disk, and keeps their photos out of the disk image cache with the same `memoryCacheKey`. The meet card's `["group", id]` stays on disk as before. A phone with no signal shows the error state, not old faces.
2. **Faces use the image cache in memory only.** `PersonAvatar` takes `memoryCacheKey`, which sets `cachePolicy="memory"` and a stable `cacheKey` of `<groupId>:<memberRef>`, so a renewed signed link does not load the photo again. There is no share, save or long-press on a face.
3. **The after screen uses the same `useBlockCapture` as the thread and report screens** (A19 item 10). The A20 branch had its own copy keyed `turnout-faces`; the merge kept one hook. Each screen that calls it gets its own key, so the report form pushed over the after screen and then closed does not let capture back on under the faces. The thread route calls it too.
4. **The server decides "not yet", the phone clock does not.** The screen shows its content only while `state` is `done`; before that it says the page opens the morning after. "Closed" is a 404 or `feedbackOpenUntil` passing (72 hours), the second by the phone clock, which only closes a page that the server would close a moment later.
5. **The person's own tile is left out.** Nobody is asked to mark themselves, and the server answers 404 for it.
6. **"I didn't feel comfortable" asks first (a Sheet), then posts to `/groups/:id/downvotes`.** It is a replayable mutation (`"feedback"`, already on the replay list), so a mark made offline is sent when the phone is back. The server answers 204 to a repeat, so a replay does no harm. The screen marks the person at once and puts it back on a failure. The copy says it is private and that the person is not told.
7. **The page says doing nothing is fine, first.** Nothing is sent and nobody is told unless the person acts. There is no count of marks and no guilt copy.
8. **Report is `router.push` to `/report` with `groupId` and `memberRef`.** It opens A21's report screen.
9. **Entries.** The plan page's dock gets "How did it go?" when the plan is done and has a group. The meet card, once the group is done, the card has closed and the latest read of the group succeeded, offers it in place of "Back to your plans". A copy the phone holds after a failed read may be stale, so it does not count. A `morning_after` push opens the after screen (`notificationRoute.ts`).
10. **The Maestro flow `after-show.yaml` runs last** (after `group-shrinks`) because it moves the server's clock to an hour past 10:00 IST the morning after, through a new operator route `POST /operator/after { eventId }`. The clock only goes forward. The flow has not run on a device.

Evidence. `src/ui/useBlockCapture.test.tsx`, `src/api/feedback.test.ts` (the five minutes), `src/screens/after/*.test.tsx`, `src/model/notificationRoute.test.ts`, `src/api/notifications.test.ts`, `src/screens/plan/PlanScreen.test.tsx`, `src/screens/meet/MeetScreen.test.tsx`, `src/ui/components.test.tsx`. The `after` operator route was called against `e2e/mobile-server.ts` and moved the clock to 11:00 IST on the morning after the seeded show.

## 2026-10-29: M4 app, A22 and A23 (settings, safety, deletion)

Where the build differs from the plan or fills a gap.

1. **One local wipe serves sign-out, a refused refresh and deletion** (`src/api/signOut.ts`). It stops telemetry, clears the query cache, the disk cache, MMKV, the image cache, the picked-file folders in the cache (`ImageManipulator`, `ImagePicker`, `DocumentPicker`, which hold the person's photo and ticket copies), and the delivered notifications and the badge, and runs through `session.onSignedOut`. Every step runs even when an earlier one fails, and the first failure is thrown at the end. The screens delete a prepared file as soon as its upload succeeds. Ordinary sign-out keeps the welcome cards seen (the plan sends it to the notice screen); deletion clears them too, so the app starts at Welcome. `KeyValueStore.clearAll()` and `Session.endLocal()` exist for this: after `DELETE /me` every token is dead, so the session ends on the phone only and makes no sign-out call.
   Sign-out ends the session on the phone first (wipe, then the keychain, then `signed_out`, in a `finally` so a throwing step cannot keep the person signed in) and revokes on the server afterwards, in the background, with the token it captured. If that token is missing or within 30 seconds of expiry, it is refreshed first. Offline sign-out therefore still forgets everything; the server session then lapses on its own. A refresh that lands after the session ended is ignored.
2. **Delete account is one route with three steps** (explain, confirm, code), not three routes. Back steps back inside the route and leaves from the first step. "Keep my account" is on both later steps, worded as a neutral choice.
3. **The data map is mirrored in `src/copy/deleteAccount.ts`.** The phone hash is named once, as kept only if the account was banned, and the consent record and reports as kept for one year under a number that does not name the person.
4. **The group is told someone left** when a plan with a group is not over and the show is within 3 hours or already started (`groupWillBeTold`, the same window as the meet card). Before the reveal a withdrawal is quiet.
5. **The privacy page shows the notice the app carries** (`NOTICE_PARAGRAPHS`), not the `GET /config` copy, so it opens offline and cannot differ from what was agreed. The version is the one on the account.
6. **`how-matching-works.md` is mirrored in `src/content/howMatchingWorks.ts`,** because Metro does not bundle Markdown. `howMatchingWorks.test.ts` fails when the two drift.
7. **The women-only switch saves at once** with the whole profile (`PATCH /me/profile` needs all three fields), through the same `saveSteps` and `runSave` the profile form uses, so the cached member follows the server. It is offered when `womenOnlyAvailable` is true (woman or non-binary). A refused save keeps the old value and says why in one line.
8. **Grievance details count as "not set"** when the name or address says "not set", the email is on example.com, org or net, or the phone is in the +1 202 555 01xx range (`grievanceNotSet`), which are the server's dev and staging placeholders. Only the production variant fails the start-up check, and only on details that were read. A config that cannot be read (offline, a server error) never blocks start. Preview builds point at staging, which only has placeholders, so they show "Details not set" like development.
9. **"Share usage data"** turns PostHog and Sentry off at once through `telemetry(prefs).setConsent`, and reads the saved choice when the page opens. The wipe removes the choice.
10. **The blocked list is read only and in memory only** (`queryKeys.blocked()`, not persisted), because it holds first names.
11. **The "Safety and 112" page is not built.** It is not in the A22 file list. The meet card keeps its Call 112 row.
12. **Both Maestro flows are written for CI and have not run on a device.** `settings.yaml` uses Chitra and puts her women-only choice back; `delete-account.yaml` uses Hari, who no other flow signs in as.

Why. Each keeps what the plan promises (a way out that is plain, nothing kept that the data map does not name, no guilt copy) and fills the gaps the contract left without a new package.

Evidence. `src/api/signOut.test.ts`, `src/model/deletion.test.ts`, `src/model/grievance.test.ts`, `src/content/howMatchingWorks.test.ts`, `src/screens/settings/*.test.tsx`, `src/screens/you/YouScreen.test.tsx` and `src/router.test.tsx`.

## 2026-10-29: M5, A17 (analytics funnel)

1. **The four funnel events are sent from the screens, not the views.** `ShowScreen` sends `show_viewed` once the show has loaded (a 404 or an error is not a view), `buy_tapped` before the ticket page opens, and `go_tapped` on every Go tap with `groups_enabled`, so the funnel also counts taps on a build where groups are off. `MeetScreen` sends `im_here_tapped` with the plan id when the person taps I'm here.
2. **`ShowView` gets `onBuy` and `onGoTapped`.** The ticket link no longer goes through `onOpenLink`, so the screen can tell a Buy tap from the listing link.
3. **The PostHog check from one Maestro run is an owner step.** It needs a PostHog test project key in the e2e build (`EXPO_PUBLIC_POSTHOG_KEY`) and the person's consent on, and CI has neither. Until then the unit tests show that each event is sent with its properties.

## 2026-10-29: device job re-run, timeouts and react-native 0.88.1

- **No re-run inside a device job.** `device-run.sh` ran the flows a second time after a failure. The second pass met the
  data the first pass changed: the seed resets members but not plans or groups, so `browse` found 0102 no longer pending
  and failed for a reason the first pass did not have. A failed device job is now re-run whole, which starts a fresh server.
  The budget's "one automatic re-run only" is a cap, so zero re-runs keeps to it.
- **Job limits are 60 minutes on Android and 75 on iOS.** Android took 38 and 43 minutes of the old 45. The large iOS
  simulator reached 45 minutes before its flows ended.
- **react-native follows Expo's patch, 0.88.1.** `expo install --check` in mobile-health asked for it, as the entry of
  2026-10-28 on Expo pins says. `@react-native/jest-preset` moves with it.
- **iOS joins a row's name.** An element marked `accessible` with text children is one element on iOS, named for example
  "Instagram or LinkedIn, Checked". Flows match these rows with a regex (`".*Checked"`, `"Seed comedy night.*"`), and
  `test/maestroFlows.test.ts` refuses a bare "Seed ..." match.
- **The "Open in" prompt wait is 10 s.** On the large iOS simulator `deeplink-show` failed with no prompt seen in 5 s.
- **You rows are scrolled to the middle before a tap.** On the small iOS simulator the grievance row stopped under the
  floating tab bar, Maestro called it visible, and the tap opened Plans. The app is right: native tabs inset the first
  scroll view, so a person can scroll every row clear. `centerElement: true` stops the scroll with the row in the middle,
  and Maestro 2.11 falls back to the visibility check for the last row, which cannot reach the middle.
- **after-show waits on `after-marked-*`, not the "Marked, privately" text.** On iOS that row's name is its label, "You
  marked Esha, privately".
- **A link to a screen opens again when the screen does not come.** On the small iOS simulator `deeplink-show` tapped Open
  on the "Open in" prompt, the prompt closed, and the app stayed on Home. The app never got the link; the same flow passed
  on the run before. `subflows/open-link-to.yaml` opens the link and waits for the screen, up to three times. Links that
  should land on Home keep the plain subflow, because a retry there proves nothing.
- **The Android capture waits for the emulator.** After all 17 flows passed, adb saw the small emulator as "device
  offline" and the first capture failed. `device-run.sh` reconnects and waits for the device before each capture.
- **Tab screens ask iOS to inset their lists.** React Native's ScrollView leaves `contentInsetAdjustmentBehavior` at
  "never". On the small iOS simulator the You list ended under the floating tab bar, and the tap on Delete account, the last
  row, opened Plans. Home, Plans and You now set it to "automatic"; `src/lists.test.ts` checks it.
- **The link prompt is matched by the app's name.** The visual capture of the meet card failed on the large iOS simulator:
  "Open in .*" matched the card's "Open in Maps" button, and the subflow then looked for an Open button that was not there.

## 2026-10-29: S21, the VPS deploy files

- **Plain systemd and Caddy on the VPS, no container.** The plan rules out Docker in production. One templated unit
  serves production and staging from their own env files; Caddy gets the certificates and replaces any
  X-Forwarded-For a client sends, so `TRUST_PROXY_HEADER=x-forwarded-for` reads the real address.
- **The app restores, then Litestream replicates.** Litestream's own restore-on-start runs inside its process, so the
  app could open an empty file first. `deploy/prestart.sh` restores before the app starts, and Litestream is ordered
  after the app.
- **Production stays off until its values exist.** `release.sh` starts staging alone until `GRIEVANCE_NAME` is set,
  so a first deploy does not crash-loop a production unit that refuses to start by design.
- **The host installs the full server workspace.** A production-only install broke the map (it reads `DESIGN.md`
  through `@google/design.md` at runtime) and the admin (it imports `shadcn/tailwind.css`). Both are dev
  dependencies today; installing them is simpler than moving them and keeps the check and the host in step.
- **The PII scan treats systemd unit names as file names.** `turnout@production.service` matched the email pattern.
  The scan already skips `name@x.png` and `pkg@1.0.patch`; `.service`, `.timer`, `.socket` and `.target` join that
  list, with a test.

## 2026-10-29: CI and hook speed

Measured over the 29 finished runs of PR 19 (medians): 23.6 minutes from push to result, 30.5 Linux and 39.4 macOS job
minutes a run. The repo is public, so the cost is the wait and the 5 macOS jobs GitHub allows at once, not money.

- **The visual capture runs one Maestro run per theme and text size, not one per story.** Each `maestro test` starts
  Maestro and its driver: about 10 s on Android and about 75 s on iOS. Forty single-story runs spent about 7 minutes of an
  Android job and about 50 minutes of an iOS job on start-up, which is why the large iOS simulator hit its limit. The
  shots, their names and the baselines are the same.
- **A story with no shot is captured again on its own, up to twice.** This is not the re-run the entry above forbids: the
  stories are Storybook screens opened with `clearState`, they read no seeded data, and the flows are still one pass. The
  capture failures seen so far were infra (the Android emulator going offline, the iOS "Open in" prompt not coming). A
  retry that passes leaves a `::warning::` on the run, and a story still without a shot fails the job as before. When a
  batch leaves more than half the stories with no shot, the device has stopped, so the job fails at once instead of
  spending its time limit on single retries. `takeScreenshot` must stay the last step of `capture-story.yaml`, because a
  shot is taken as a passed story; `test/maestroFlows.test.ts` checks it.
- **Device jobs need `check`.** A run whose types, lint or unit tests fail does not spend 40 minutes on devices. `check`
  ends before the native builds, so a green run waits no longer.
- **Switches for the device jobs:** the labels `ci:skip-device`, `ci:force-device` and `ci:fail-fast`, and the same three
  choices on a manual run. The skip is for a change to shared paths (src, e2e, package.json) that cannot reach the app. It
  is ignored when `apps/mobile` or `packages` changed, so a label cannot let `ci-gate` pass on an app change; any other
  skip with mobile paths changed leaves a warning on `ci-gate`. Force wins over skip. The labels are read from the API,
  so a re-run sees a label added after the push.
- **`check` and its halves run their parts side by side** with `bun run --parallel --no-exit-on-error`, so every failing
  part still reports and the exit code is still non-zero. `bun test --parallel` runs the files in worker processes. Locally
  (4 cores) `check:server` went from 64 s to 27 s, `check:mobile` from 42 s to 25 s and `check` from 106 s to 50 s.
  With everything sharing the cores, the map bundle tests and the ticket upload limit test take 3 to 4.5 s, close to
  Bun's 5 s default, so `bun test` runs with `--timeout 15000`. The timeout only catches a hung test; no assertion changed.
- **The write benchmark test writes to /dev/shm when it exists.** It checks journal modes and row counts, not disk speed,
  and its 1,600 fsyncs took 21 of the 46 s of `bun test`. On /dev/shm it takes 0.5 s.
- **The pre-commit checks run as a parallel group after the format job,** which stays first because it restages files.

Tried and not taken:
- Caching `~/.bun/install/cache`: it is 1.8 GB, and `bun install` takes 7 to 13 s on Linux and about 23 s on macOS, so a
  restore would cost as much as it saves.
- Caching the Playwright browser: the step is 20 s and most of it is the apt packages that `--with-deps` installs anyway.
- More Playwright workers: 2, 3 and 4 workers all took 143 to 145 s locally, so the suite is not bound by workers.
- An AVD snapshot cache: the emulator boots in about 1.4 minutes of a 40-minute job, and restoring a 2 GB snapshot costs
  about half of that. Not worth a new way for the emulator to start badly.
- Sharding the flows over two devices: flows share seeded members (104 and 105) and three move the clock, so they cannot
  run at the same time on one server.
- A docs-only skip of `check`: `check` is 2.2 minutes, it lints DESIGN.md, and tests read docs and flows.

## 2026-12-08: git hooks keep only the fast jobs

Decision. Pre-commit runs the formatter and the gitleaks scan, and there is no pre-push hook. The full check took 4 to 7
minutes per commit and the browser tests ran on every push, which on a 2-core machine stopped work for most of an hour.
CI already runs `check`, `e2e-web` and the device jobs on every pull request, so they still gate a merge.

## 2026-12-08: audit fixes, react-server-dom-webpack removed, cross-spawn held back

Decision. `bun audit` on `main` showed 2 critical and 5 high findings. This change leaves the accepted high (`zod` 3 in
build tools, release gate item 16) and the three Windows-only `cross-spawn` advisories (1 critical, 2 high), which wait
for the release-age rule.

- **`react-server-dom-webpack` is removed from `apps/mobile`.** It was a dev dependency pinned at 19.3.0, which has the
  React Server Components remote code execution advisory (GHSA-xqc2-xf4c-x3h3). Nothing in the app imports it, and
  `expo-router`, `jest-expo` and `@expo/router-server` list it as an optional peer, used only for server components,
  which the app does not use. The fixed 19.3.1 needs `react` ^19.3.1, while SDK 58 pins `react` at exactly 19.3.0, so
  removing it beats bumping React past the SDK. If the app ever turns on server components, add it back at a fixed
  version.
- **`bun audit fix` moved `ws` (7.5.14, 8.23.0), `node-forge` 1.4.4, `hono` 4.13.16, `@hono/node-server` 2.1.6 and
  `terser` 5.51.3** inside their ranges. All are older than 14 days.
- **`cross-spawn` stays at 7.0.6.** `bun audit fix` also took it to 7.1.1, which ignores `minimumReleaseAge`: every
  7.1.x release came out on 2026-11-28 or 29. The three advisories (GHSA-ghv9-86vm-4v8m, GHSA-m6qr-m48x-3xhh,
  GHSA-w3gc-668g-rf8f) are command injection on Windows only, and `cross-spawn` runs only in build and dev tools here
  (Expo CLI, Jest, Storybook, Sentry's bundler plugin), on Linux and macOS. Renovate picks up 7.1.x after 2026-12-13.

Found on the way, not changed here:
- `bunx expo-doctor@1.21.5` fails on "packages match the SDK": 20 packages are behind the latest SDK 58 patch (`expo`
  58.1.1 and the `expo-*` modules). That is drift on `main` as Expo shipped patches, not this change. The update
  changes native code, so it needs a new development build and a phone run. `expo` 58.1.1 is also younger than 14 days.
- `bun run doctor` in `apps/mobile` calls `expo-doctor`, which is not installed; CI runs `bunx expo-doctor@1.21.5`.
- On a 2-core machine the map bundle tests and the ticket upload limit test pass alone but take over 15 s under the
  parallel `check` (tuned on 4 cores, see "CI and hook speed").

## 2026-12-08: Townscript retired; BookMyShow blocks the dev box

Decision. The Townscript adapter is removed. Townscript and Townhall are discontinued: `POST /listings/event/radar` answers
`405` and every page shows a shutdown notice. The adapter, its test and its two fixtures go; the registry and the
`--sources` usage line lose it. Rows already stored stay as they are (a source that stops running never delists, see
Invariants) and leave the listings once their dates pass. `townscript` keeps its trust tier in `catalog/listability.ts`
so those rows still dedupe the same way. Other tests that use `"townscript"` as a sample source name are unchanged.

Not changed: BookMyShow. On 2026-12-08 the sync on the AWS dev box got `403` from QUICKBOOK, and so did the home page and
`robots.txt`: Cloudflare's "Attention Required" page for the whole address, not for the adapter's request. No code
change fixes that, and the project does not work around a site's bot protection. Whether production can reach
BookMyShow depends on where it runs; check the source health page after a deploy.

## 2026-12-08: CI keeps only the jobs that finish in about 5 minutes

Decision. `ci.yml` runs `changes`, `check`, `secrets`, `e2e-web` and `mobile-health` on every pull request and push to main;
each took 0.2 to 5 minutes over the last runs. The native builds and the four device jobs (Maestro flows and visual capture)
took 15 to 150 minutes a run and often hit their timeouts, so they moved unchanged to `mobile-device.yml`, which runs only when
started by hand. `mobile-canary.yml` lost its weekly schedule for the same reason. The two expo-doctor steps in
`mobile-health` report without failing the gate until the SDK 58.1 upgrade (about 2026-12-16). Device behaviour is checked by
hand on the Mac simulator or a phone before a release, or by starting `mobile-device`.

## 2026-12-08: Expo SDK 58 patch set moved to 58.0.26

Decision. `expo` goes from 58.0.22 to 58.0.26 and the app's Expo modules to the versions in that release's
`bundledNativeModules.json`, plus `@sentry/react-native` 8.28.1 and `react-native-safe-area-context` 5.11.1. Every new
version is older than 14 days. The latest patch, 58.1.1 (2026-12-02), and the modules released with it on 2026-11-26 and
2026-12-02 are younger than `minimumReleaseAge`, so `expo install --check` and `expo-doctor` still list 10 packages
(down from 20). Move to 58.1.1 once it is 14 days old, about 2026-12-16; that clears both checks.

`expo-modules-core` 58.1.0 pulls `expo-modules-jsi` 58.0.23, which still has the Swift 6.2 data race in
`withEncodedValue`. The `bun patch` moves to `patches/expo-modules-jsi@58.0.23.patch` with the same edit, and the 58.0.21
patch is removed. `jest-expo` stays at 58.0.11 and excluded, as before.

These are native modules, so the change needs a new development build and a run on a phone before a release.

## 2026-12-23: Bun 1.5.0

Decision. Every Bun pin moves from 1.4.3 to 1.5.0: `packageManager`, `@types/bun`, the six workflows, `eas.json` and
`deploy/setup.sh`. The `bun` package in `bun.lock` moves with them. It is only a peer of `bun-plugin-tailwind`, but
`bun run` uses that copy, so the tests and the map bundle would have stayed on 1.4.3.

Version age. 1.5.0 came out on 2026-12-18, so the 14-day rule was waived for the Bun packages only, with
`--minimum-release-age-excludes` on that one install. `bunfig.toml` is unchanged, and no other package moved.

## 2026-12-23: Booking opens in the system browser tab, and we ask "Did you book?"

Decision. Book and the listing credit open in Chrome Custom Tabs or Safari View Controller through `expo-web-browser` 58.1.0
(`apps/mobile/src/api/browser.ts`). The link carries `utm_source=turnout&utm_medium=referral`. When the person comes back, the ticket
stub asks "Did you book?" and the answer goes in `booking_answer`. The admin's event list shows book taps and the people who said
they booked, side by side.

Why not a web view that watches for the confirmation page:

- Payment breaks. Razorpay hides UPI apps in a web view unless the merchant's own checkout opts in, and calls a web view "not
  recommended" (https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/webview.md). The checkout is not ours
  to change.
- Google refuses its sign-in in a web view (https://developers.google.com/identity/protocols/oauth2/policies), and a web view
  does not share the logins and saved cards the person has in their browser.
- District's terms forbid framing its pages. Rules that spot a confirmation page also break each time a site changes.

Why the numbers are what they are:

- The tab tells the app nothing about what happened in it, and none of our sources offers a conversion callback. A member's answer is
  the only signal we can get without the host. Many people will not answer, so it is a floor.
- A host can give the real number: Luma keeps the UTM values per guest and puts them in the guest list a host can download
  (https://help.luma.com/p/event-referrals, https://help.luma.com/p/download-guest-csv), and MeraEvents has a registrations API that
  needs the host's key (https://docs.meraevents.com/docs/api-integration/registration-data).
- The link has no click id or member id. A Luma host already sees our tag next to each guest's name, and an id there would tie that
  named guest to one Turnout account. The privacy notice says that we give hosts totals, and that a host may see a guest came from us.

Details worth knowing:

- `openBrowserAsync` resolves as soon as the tab opens on Android and when it closes on iOS. Setting the question after it works on
  both, so nothing listens to the app's state.
- It is called with no options. On Android that opens the tab in its own task, so switching to a UPI app and back keeps the page.
- It is a native module: it needs a new development build and a store build, and cannot go out as an update over the air.
- On iOS the page lies over the whole app, so a tapped notification or link closes it first (`closeInApp`).

Not done: a reminder for a booked event, a booking question on the website, following a payment, and selling
tickets ourselves.

## 2026-12-24: Visible light and motion in the app: Skia, a logo, always dark

The owner looked at the first premium round on a phone and found it flat: no visible motion, no logo, a white launch screen. The app
now has a drawing engine, an identity and one look.

- **Skia is in** (`@shopify/react-native-skia` 2.14.0, the version Expo SDK 58 bundles). The earlier plan said Reanimated and SVG were
  enough. They cannot draw moving light, foil or a blurred headline. It is a native module: it needs a new development build and store
  build, and cannot go out over the air. It stays out of list rows (DESIGN.md, Light).
- **The app is always dark** (`userInterfaceStyle: "dark"`). Light on a dark stage is the look, and one palette is one thing to get
  right. The light tokens are still generated, so following the system again is that one setting plus a look at each screen.
- **The logo is ours, drawn from one shape** (`src/ui/markShape.ts`): one person and two turning up, a T. `scripts/build-icons.ts`
  draws every icon from it, so nothing waits on a designer, and a later logo replaces one file.
- **The splash is the first frame of the opening.** The native splash holds the one who waits; the app draws the same shape in plain
  views at the same place, because a canvas shows nothing until its second frame.

## 2026-12-24: Sign-in takes a mobile number of any country

Decision. `normalizePhone` accepts a valid mobile number of any country, stored in E.164. A bare number is still read as Indian, and a
+1 555-01xx number still needs the allowlist. The app has a country picker, India first, and formats and checks numbers with
`libphonenumber-js/mobile` 1.13.15, the package and version the server already used.

What it costs and what limits it:

- Meta prices an authentication message by the number's country, and its rate cards charge more for most countries than for India
  (https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing). `priceInr` in `tunables.ts` and the spend alerts
  still assume the Indian price, so they read low when codes go abroad.
- The limits hold for every country. That day they were 3 codes in 15 minutes and 10 a day per number, 30 a minute and 300 a day per
  address, and 200 delivered codes a day for everyone. That last cap is the ceiling on spend, and also the way to do harm: someone
  who uses it up pauses sign-in for the day. This entry said that takes many addresses. It did not, because one address had 300 a
  day. Since 2026-12-31 one address has 60, so it takes at least four (see that entry).
- There is no money to earn from us by pumping codes, as there is with SMS, because no carrier is paid per WhatsApp message.
- Each number has one accepted spelling (a Mexican number with the old 1, or a Brazilian one without its ninth digit, is refused), so a
  ban or a limit cannot be walked around by writing it another way.

Not done: a separate daily cap for numbers outside India, and prices by country in the spend alerts. Add the cap first if codes start
going abroad that nobody uses.

## 2026-12-24: One light, neutral cards: the app goes from quiet to lit

The owner used the round with visible light on a phone and found it too colorful, and the card motion out of place in the app's look.
That round had given each category its own light (orange, violet, crimson, teal, blue) and lit every card, chip and icon with it, over
neutrals shifted toward purple.

- **The neutrals are the ones from the design spec again**, and the poster art stands on its three warm tones.
- **There is one light**, made from the orange the palette already had. The other four are deleted with the code that picked one.
- **Cards, tickets, chips and icon wells have no color at rest.** Color comes on touch, on arrival and on an "on" state.
- **List motion is calm, once-only moments stay rich.** The invite, coming in, the booking stamp and a posted review keep theirs.
- The icon is drawn in the same orange, so it needs a new native build to show on the home screen.

This changes "Visible light and motion" above only in color and amount: Skia, the logo and the always-dark setting stay.

## 2026-12-24: One control and one sheet instead of rows of chips, and photos in the app

The owner asked for the filters to be rebuilt after seeing a prototype, and for photos without waiting on a review of the sources' terms.

- **Home reads every event to come once and filters on the phone.** The list is about 500 events. Every option can then show its count, a
  choice needs no request and works offline, and the person's place is in no request. `/api/events` takes a `limit` up to 1000 for this.
  If the city grows past a few thousand events, move the counts to the server.
- **The solo, beginner and newcomer chips are gone from Home.** Two of 470 events had the solo tag, so the chip led to an almost empty
  list. The badges stay on the cards.
- **`image_url` is now sent**, https addresses only. The app loads the picture from the source and credits the source on the event page.
- **Trade fairs, job drives and sales have a tag** (`audience:trade`) and stand behind one row at the end.

Details and evidence: `docs/technical/plans/mobile-finding-events.md`.

## 2026-12-24: "I'm coming" for hosts with no booking page

Decision. Some hosts take people only over WhatsApp or Instagram. For those events the app has "I'm coming" in Book's place. It puts
the member on our list (`rsvp`), saves the event so the reminder covers it, asks if the host may have their first name, number and
Instagram name, and then opens the host's WhatsApp or Instagram. The operator adds such events by hand (Add event on the admin's
Events page) and takes the list to the host from the Leads page.

What we chose, and why:

- **The member types nothing we already have.** We hold the name and number from sign-in, so the form shows them. Instagram is the one
  field, and it is optional.
- **Sharing is a separate choice, and "no" still puts the person on the list.** Consent under the DPDP Act has to be free and specific,
  Apple does not allow a feature to depend on personal data it does not need (5.1.1), and Google wants an affirmative action after a
  clear disclosure (https://support.google.com/googleplay/android-developer/answer/10144311). It also fits what people are used to:
  Partiful does not show a guest's number to the host unless the guest allows it
  (https://help.partiful.com/en-us/articles/15525420-what-information-can-i-see-about-my-guests).
- **It never says booked, confirmed or expected.** The host has not agreed to anything. The page says it is our list and to check there
  is room.
- **A person hands the details over.** The host has no account. The operator writes the message in the admin and sends it. The member's
  app then says the host has their details, because taking it back no longer reaches the host.
- **We do not charge per name.** Google Play forbids selling personal data, with or without consent (the same policy page). A host can
  pay for being promoted. See `docs/product/guide.md`.

Which events it covers. An event has no booking page when its link opens WhatsApp or Instagram (`hostApp` in
`packages/contract/hostLink.ts`). There is no column for it. In the synced data of 2026-12-08 all 477 listed events had a page, so
today only events added by hand get this. Since 2026-12-29 one added by hand can have a booking page too, and then it has Book.

Events added by hand use the seeded source `manual` with `origin = 'operator'`, through `putEvent`. No sync fetches that source, so
none delists them; the operator takes one down with a tick in its edit form. Dedupe leaves them alone (`catalog/dedupe.ts`): a merge
could carry the people on one list to another date, host or booking page. If a site lists the same event too, both show until the
operator takes one down.

Details worth knowing:

- The app opens WhatsApp and Instagram links outside its browser tab, where the person is signed in. Only a WhatsApp number takes a
  first message (https://faq.whatsapp.com/5913398998672934); Instagram documents no such link.
- The list closes when the event starts, is hidden, or can be booked on a page. In each case the app no longer shows the member their
  answer, so they could not take it back, and nothing may go to the host.
- Agreeing to share covers one host and one day. The row keeps both (`host_id`, `day`), and an agreement counts only while the event
  still has them (`AGREED_SQL` in `social/rsvp.ts`). So an edit or a sync that moves the event needs no guard of its own.
- A started event keeps its date, because the people on its list said they were coming that day. The rest of it can still be edited.
- Coming off the list deletes the answer, unless the host already has the details. Then the row stays with `left_at`, so the app still says
  so if the person comes back.
- Saying it or taking it back fails at once when the phone is offline. A queued answer could hand details over hours later.

Not done: a login for hosts, sending the list by itself, a list on the website, a limit on places, "Did the host reply?".

## 2026-12-28: getting home by metro, from a checked-in list

Decision. An evening event says which metro station is near, how far it is in a straight line, and when the last trains leave. The app and
the site share one pure rule with its words, `packages/contract/gettingHome.ts`. No maps API, no route, no travel time and no location of
the member: the venue's point is enough.

- **Stations** are in `packages/contract/metro.ts`: 56 places from Wikidata (CC0). A test checks that the stops of each line follow each other
  400 m to 2 km apart. A new line is an edit to that file.
- **One time for all lines, 23:00 at the end stations.** The [official page](https://hmrl.co.in/train-timings/) says 23:35 for the Green
  Line and a [newspaper](https://www.siasat.com/hyderabad-metro-timings-revised-last-train-at-1100-pm-3290451/amp) says 23:00 for all. The
  earlier one leaves nobody waiting. A station in the middle of a line sees its last train after that, and the words say so.
- **The time expires.** It has the day it was checked, and 90 days later it stops showing by itself, in old builds of the app too. Someone has
  to read the page again and change `LAST_TRAIN` before 28 March 2027.
- **An approximate point needs no new field.** The public API already answers `null` for a venue placed only at the middle of its area
  (`src/web/queries.ts`), so a point the app receives is exact.
- **Directions** opens `geo:` on Android and `maps.apple.com` on iPhone, which has no handler for `geo:`. When neither opens, Google Maps
  opens in the browser tab.

## 2026-12-28: the price for one person, from the source's tickets

What was wrong. We kept only a District page's `lowPrice`, so a club night with "Female Entry" 1999 and "Male Entry" 2999 said 1999 to everyone.

Decision. Keep each ticket's name and price as printed, and work out from the names what one person pays. The rule is
`ticketPrices` in `packages/contract/price.ts`. It reads ticket names only, whole words only, and treats a name it does not know as a
ticket for anyone.

- **The number is decided at ingest**, like category and area. `event.price_min` is the lowest amount that lets one person in, whoever they
  are, so the API's `max_price`, the phone's "Up to ₹500", an old app and the admin all go by it without reading names again. The source's own
  lowest price stays in `listing.src_price_min`.
- **With women's and men's prices** that amount is the dearer of the two lowest. With GA and VIP for each, it is the men's GA and not the
  men's VIP: nobody has to buy VIP to get in.
- **An amount is a headline only when a woman and a man going alone pay the same.** So "General" 500 beside "Group of 4" 1800 says ₹500,
  and a lone "Couple Entry" or two women's phases say "See tickets". Free needs the same: a lone free ladies' pass is no free event.
- **A price only women can pay, with no men's or general ticket**, still counts as the price for one in the filter, since it is the only
  one known. The headline gives no amount.
- **A number after "entry for" is people only when it ends the name** or leads to "with". "Entry for 7 PM" and "Ticket for 5 km" are for anyone.
- **Tickets come from another source's listing when the primary has none.** AllEvents and District list the same club nights, and
  AllEvents gives only the lowest price. The booking link stays the primary's.
- **At most 12 tickets are kept**, and the cheapest for women, men, anyone, kids and groups is always among them.
- **Sold-out tickets are kept.** District marks them. They count only when nothing else is left for that person, so a sold-out men's ticket
  still stops the women's price from standing for everyone.
- **"Stag" alone is a man.** Listings here use it that way beside "Female" and "Couple".
- **A page that could not be read keeps the stored tickets.** Otherwise the women's price would come back for a day.
- **Who can carry it next.** Growezy already sends ticket names and prices in the page we read. MeraEvents sends a lowest and a highest price,
  and Luma's answer has a `max_price`; neither names a ticket. Communitie and BookMyShow give one lowest price, and AllEvents one price text
  per card. None of them was changed.

## 2026-12-28: weekly picks are an edition

Decision. The weekly picks and a later festival collection are one thing, an edition: `src/catalog/edition.ts` (`edition`, `edition_item`),
`packages/contract/editions.ts`, the admin's Picks page, `GET /api/editions/current` and `/api/editions/:slug`, `/picks/<slug>` on the site
and `picks/[slug]` in the app.

- **The weekly title is counted, never stored.** `editionTitle` in the contract writes "Five for the weekend" from what is still shown, so
  the site, the admin and the app never say five when there are four. A collection has its own title.
- **An item drops out by itself** when its event is muted, delisted, started or moved outside the edition's days. The answer carries
  `picked`, the number chosen, so the screen can say some are gone. A published edition that is over still answers, so an old link says
  it is over instead of failing. A draft and an unknown address are the same 404.
- **Home never waits and never jumps.** The card has its own saved query. While it loads, fails or is empty there is no row. An answer that
  arrives with the list already on screen is held until nobody can see the rows move: before the first rows show, another choice, a pull, or
  while Home is behind another page or another app. So an answer read after a return from the background shows from the next time on.
- **The card belongs to the open view.** It shows with no time chosen, this week or the weekend, when the edition has a day in it, and nothing
  else chosen. With an area, a price, a kind or Near me picked today the member asked for a list, and picks that ignore the choice would be
  wrong in it. An area or a price Home remembers from another day does not count, or those members would never see picks. No filter was added.
- **The soonest weekly edition comes first,** in the API, on Home and at `/picks`, so next week's can be published early. Collections are
  newest first.
- **The admin's write handle** may now write `edition` and `edition_item`. Each write leaves an `operator_action` row. Publishing needs three
  listed events still to come. A published edition can still be saved after some have started, so a wrong line can be corrected.
- **A new view source, `picks`.** None of the others fits, and hosts are shown where people came from. `view_log.source` has a CHECK, so
  step 2 rebuilds the table. Deploy the server before an app that sends it: an older server refuses the whole batch.
- **The site's page** has a description and social tags with the first event's picture, for the preview in WhatsApp. It has no canonical or
  noindex, as no other page has. `/picks` sends to the current edition, or says there is none.
- **A link opened during onboarding** is held and opens after it, the same as an event link.
- **Nothing about a member is stored.** `edition_opened` goes to PostHog after a yes to usage data. We do not count opens of an edition on our server.
- **Not built:** a push notice.

## 2026-12-28: changed or called off

A member who saved an event, said "I'm coming" or "I'm going alone", or answered "yes, booked" is told when it moves or is called off.

- **What was told is kept per event, not per member** (`event_told`). Everyone with a plan from before a change is told the same thing at
  the same time. Someone who plans later has seen the event as it is now, so the pass compares the time of the plan with the time of the
  change. That needs no new data about anyone. Events people already plan for start from today's values, so the first run tells nobody.
- **A new value is told after 5 minutes, and a second move not before 30 minutes after the first** (`tunables.eventChange`). Dedupe can
  switch between two listings and back, and an operator can slip. Called off, and on again, wait only the 5 minutes.
- **One push for one change.** The reminder of an event waits while a change is about to be told, and the notice of a change then stands for the reminder when the event starts within 24 hours.
  It waits until 30 minutes before the start at most (`reminderByMinutes`), so a source that keeps flipping cannot hold it back for good.
- **Quiet changes.** A start that moves by less than 15 minutes, measured from what was told, so small moves add up. A day that gets a
  time or loses it. The end, the price. A new venue row for the same place: exact points within 100 m, or a similar name in the same
  area and not more than 1 km apart. A listing that rolls on to its next date after the start has passed.
- **Same channel as reminders.** The app has no switch per kind and the server no quiet hours: the phone's own setting for "Plans" is the
  switch. The push says that an event changed and never which. The page reads what moved from the notices, in the answer of `GET /saves`,
  so it needs no request of its own.
- **Only the operator calls an event off.** The state is `cancelled`. Sync leaves it, its listing and its facts alone until the operator
  undoes it, and another site's listing of it joins it instead of making a new event. An undo before anyone was told is silent. After
  that, members are told once that it changed, and the page says it is on again.
- **A call-off is told whatever else hides the event.** A mute or a source that is off keeps an event out of the lists. It does not keep
  someone from travelling to it, so the push, Saved and the event's own page still say it is called off.
- **A move to another day keeps the event.** Luma, District and MeraEvents have no slot id, so we use the day of the start. A record with
  one date, whose only other date was still to come, takes its listing along. Sources with their own slot ids are left alone: to
  them a new id is another occasion, not a move.
- **An event that dedupe merges into another points at it** (`event.merged_into`). Its old page and calendar file lead to the other one with a 302, and a pick of it
  is a pick of the other one (`editionPicks`). A `/go/<old id>` link stays a 404: only an event's own page makes one, and that page has moved. The ticker tells its members what moved, and moves their
  plans to the event that stays. "Tell the host" does not go along to another host.
- **A site that drops a listing has not called the event off.** Saved says it is no longer listed. There is no push and no page.
- **`GET /api/events/:id` stays a 404 for a called-off event unless the caller sends `?called_off=1`.** An app from before this change
  would draw it as a normal event with Book. The new app asks, and the answer has `status: "called_off"`. No list, feed, map or search has it.
- **"I'm coming" and "I'm going alone" are left as they are.** Their lists, counts and hand-overs read `listable_event`, so they close by
  themselves, and an undo brings them back.
- **Known limits.** A member whose reminder went out before the event moved gets the change but no second reminder. The line about a move
  goes with its notice after 30 days. A called-off event that a site moves to a new date stays off until its day is over or the operator undoes it. A listing
  with one date that shows the next one before the first has begun reads as a move.

## 2026-12-28: listings that are events, sorted by what they are

Of the 151 events we listed on 2026-12-24, 83 were `other`, so the kind filter could not find them. Eight of the 151 were advertisements.

- **The venue's name is a third signal, after labels and title.** Only a comedy club or theatre and Hard Rock Cafe count. In both
  snapshots every evening there whose title said nothing was comedy or a band. HITEX does not count: it also had a Christmas park.
- **Performers' names are not a signal.** "A R Rahman Live" stays `other`, because a list of names is never complete and "Live" is said of
  comedians and singers alike. AllEvents does publish its own labels for each event, which we do not read. In the test fixture its first
  label was right for all 13 events where it says comedy or music, so that is the next thing to try, measured on a full run.
- **A New Year's Eve party is nightlife,** unless a DJ or a qawwali already makes it music, or the title says worship, retreat or fest.
- **No data step.** Sync writes the kind and the tags again for every upcoming listing it sees. Past events need nothing.
- **Advertisements are held by the words of an offer, never by who posts.** There is no rule for a home address. AllEvents names a private
  person as the host of their own post, so "no known host" cannot tell a home from a venue, and people do hold a kirtan at home.
- **Midnight on AllEvents is a day with no time.** A stored event keeps its id and its people, and the change notice stays quiet, because a
  day that loses its time is a quiet change. A real party at 12:00 AM loses its time too. We accept that.
- **Health.** The filter takes 14 of 325 AllEvents listings and 2 of 27 from MeraEvents. A source looks unhealthy below half its usual
  number, so neither comes near it.

## 2026-12-28: what the evening is like, and how to find the host

A person who thinks of going alone asks whether they can eat there, whether it is a bar, whether they will be put on the spot, and which
table to walk to. The host answers once, and the operator types it in.

- **The answers are columns on `organiser`, with one on `event`.** `food`, `alcohol` and `taking_part` are the host's. `find_us` also has an override per
  event, like `newcomer_note`, because the place changes from week to week. The words are in the contract, since the app and the site say the same.
- **Null is "nobody has said", and it shows nothing.** No page says that an answer is missing, and nothing is read from a title or a description.
- **A host's line lasts 60 days from `find_us_checked_at`.** The query that serves it leaves an older one out, so no job has to run. The
  admin's form sends every field, so saving the same line again does not count as a check: only a new line or "Still right" does.
- **A host's line is about one place** (`find_us_venue_id`), which the operator picks from the venues of the host's events. An event somewhere
  else goes without, because no line is better than a wrong one. A host with a line for every place gives each date its own.
- **An event's own line needs no date.** It goes with the event: the pages drop it once the event is over, and sync clears it when the event
  moves to another place. The host's line does not take over there, since it is about the old place. Another source that spells the venue
  another way makes a new venue row, which is no move: `sameDoor` compares the names, the areas and the points. It is stricter than the
  rule for telling members of a move, because two cafes in one building are not one door.
- **The line is refused, not scrubbed, when it holds a phone number or an email address.** The operator can then ask for a better one.
- **The day of the event** is the Indian day of the start until the end, or 3 hours from the start when no end is known and it runs past midnight.
- **The app now keeps the event pages a person opened on disk,** at most 50, of events to come, in the encrypted cache that sign-out clears.
  Without that the line was gone after a cold start with no signal, which is how people stand at a door. A page the server has said is gone is not kept.
  A page opened by its slug is kept under the event's id too, because Saved opens it by that.
- **The disk cache lasts 14 days from the last use of the app,** up from one. A page is opened days before it is read at the door. Old lists do no
  harm: they are asked for again once there is a network, and what has started is left out on the phone.
- **"Send the plan" leaves the line out.** The message is for a friend who wants to know where the person is, and a copy in a chat would not
  change when the line does.
- **"An event's host, note and how to find them" in the admin opens the event first.** The form used to start empty and save all it had, so
  adding one line would have removed the event's host and note.

## 2026-12-28: places to go on any day

Why the product has them is P6 in `docs/product/decisions.md`. How they are built:

- **A table of its own, `city_place`** (`src/catalog/cityPlace.ts`). `venue` is written by sync and merged by dedupe, and `catalog/place.ts` compares
  venues. A place is written by a person and never merged, so it shares neither.
- **The import makes drafts and never touches the operator's work.** `edited_at` marks a row the operator has saved, published or unpublished, and
  the import leaves its words alone. The photo and its credit have no field in the admin, so a draft takes them from the file whoever saved it, and a
  published place only gets back a file that is lost. The file's sources for each line stay in the file.
- **Photos are copied, not linked.** They come from `upload.wikimedia.org` only, one a second, at most 15 MB, with no redirect followed, and go through the
  re-encode that profile photos use (`src/utils/image.ts`, moved out of `app-api`). That drops the camera's data and bounds the size.
- **A photo is served at `/place-photos/<file>`,** outside `/places/`, whose links open the app. The name must match a fixed pattern and the key is always
  `places/` plus that name, so no address reaches a member's photo in the same store (`test/places.test.ts`). The name has the picture's hash in it, so it
  is cached for good. The API gives the path without the host: behind Caddy the server sees `http` and would name the wrong address. The app puts
  its own server in front.
- **The app orders the cards once per visit.** The nearest come first when the person has said yes to location and the phone allows it. The screen
  waits at most 1.2 seconds for the phone, then keeps the server's order, which goes round the kinds and areas. It never asks.
- **The row on Home** is the last of the prompts, and stands alone only where there are none and the list has 6 cards or fewer. It waits like
  the weekly card does, so it never pushes the list.
- **A place's page says where the metro is and nothing about the last train.** That needs an end time, and a place has none.
- **An event opened from a place counts as `place`** (step 5 widens the CHECK of `view_log.source`). As `link` it told a host that people came through a
  link they had shared. Opens of a place itself are not counted.
- **The site's footer links to `/places` from 6 published places** (`PLACES_MIN`), the app's own rule. `siteResponse` takes the link out of the page below that,
  because most pages have no database at hand.
- **The page is the event page's own parts** (`Hero`, `TopBar`, `PageLight`, `Section`), with the photo cropped to fill the stage. An event's poster is still shown whole.

## 2026-12-28: the end and the labels AllEvents already sends

AllEvents gave 120 of the 151 listings of 2026-12-24, and we threw away the end times and labels on the page we already fetch. The rules are in
`data-model.md`, 6.2. The numbers are from the test page of 45 events.

- **23 of the 45 have an end that differs from the start, and we keep 18.** Every epoch is the clock in India written as UTC, by the page's own words.
  A test holds that for all 45.
- **The five we drop would each have said something false or unproven.** A marathon from 5 to 6 AM, a conference from 7 to 8 AM and a talk of one hour: one
  hour is what stands there when nobody gave an end. A food fest of three days that ends its first day at 11:59 PM. A tour whose end is its second
  show, a week later. A real event of one hour loses its end too. We accept that.
- **An end days later is kept for a fair only.** It opens by noon and closes later than it opened. The fairs and fests of the test page open between
  10 AM and noon, its stand-up from 3 PM on. A show with an end days later is a run of shows, and the end would say that one show lasts all week. A second
  morning is a run too, so an end on another day counts as one occasion only within 18 hours. We cannot tell a workshop or a play on two days,
  11 AM and then 4 PM, from a fair, and that end is kept.
- **The labels speak last, through a short list.** Kinds were written down by hand first, then compared:

  | Rule | `other` | Wrong |
  |---|---|---|
  | Title and venue only, as before | 18 | 1 |
  | Labels first, today's word rules | 6 | 17 |
  | Title, then `categories` by the word rules | 6 | 7 |
  | Title, then `gemma_categories` by the word rules | 3 | 8 |
  | Title, then `gemma_categories` through the list | 2 | 1 |
  | Title, then `merged_lookup` through the list | 1 | 1 |

  `merged_lookup` starts with `gemma_categories` and is there when that is not. Its scores are fewer than its labels, so they are not used. The list was
  made on this same page, so expect less on a full run. The one wrong kind is wrong today: "Lets Talk About It" is stand-up, and "talk" in a title
  means community.
- **A label never makes a tag.** "Beginners", "free" or a language from this source is not something we can stand behind. Trade fairs are still found by
  the title alone.
- **No data step and no notice.** The next sync writes both to upcoming events and clears an end that is no longer sent. The change pass compares
  the start and the place only, so members hear nothing (`test/allEvents.test.ts`).
- **What an end changes.** Reviews open, "I'm going alone" closes and booking clicks stop counting at the listed end instead of 3 hours after the start. The
  getting home lines can say that the metro will have stopped. The calendar and the shared plan carry the end. A fair of several days has no "When will
  you leave?", but a time somebody has set for its start stays with its reminder. It has no getting home card either: `gettingHome` now asks that an event
  which starts by day ends the same night, so a fair that closes at 9 PM on Sunday says nothing on Friday morning. It keeps its page and its "how to find them" until its last day, and is asked about after that day.
- **A featured event had another event's date.** It is on the page twice, first in the banner with no date, and the parser read on into the first card of the
  list. The education fair of 12 September, 10 AM was published as 19 September, 6 PM. `findCardBlock` now takes the card itself, and a test compares every
  start with the page's own list. The next sync corrects upcoming events, and members who planned one are told that the time changed.

## 2026-12-28: when will you leave

What it does is in `docs/product/guide.md`, and the evidence in `docs/product/feature-options.md`. How it is built:

- **The phone keeps the time and gives the reminder.** The server never learns either. That is one table and one push kind less, it works with no signal, and the
  notice and the store forms stay true as they are: data that never leaves the phone is not collected. It is lost with the phone or a sign-out.
- **An inexact alarm.** Without `SCHEDULE_EXACT_ALARM`, `expo-notifications` calls `setAndAllowWhileIdle`. Android says such an alarm
  [never comes early and comes within an hour](https://developer.android.com/develop/background-work/services/alarms), and later still under battery saver or Doze.
  The exact permission is for alarm clocks and calendars and is reviewed by Play, so we take the hour. An iPhone keeps the minute.
- **One sync makes the phone agree with what is known.** It compares the stored times with the newest copy among the event page, Saved and Home, and with the plan, then cancels
  and schedules the difference. It can run at any moment and any number of times. A failed read changes nothing.
- **A moved start keeps the old entry without a reminder,** so the page can say that the start changed. Called off, gone, begun or no plan deletes it.
- **What counts as moved is the server's rule** (`sameStart` in `packages/contract/eventStart.ts`), or the phone would drop a reminder over a move nobody is told of. The entry keeps
  the start the time was set for, so small moves add up, and the card and the sync work it out from the same two values whichever answer comes first. The server measures
  from what it last told, which is at most a small move away from that start. Between the two, a move of 15 minutes or a little more can reach the phone without a notice, and then the card says so.
  When Saved or Home brings a real move first, the sync has the event's page read again.
- **An event page is asked for again** at each start and return while a time is set, one read for each event.
- **The reminder is shaped like the server's `event_reminder`,** with its own `noticeId`, so a tap goes through the routing there is. That tap is not counted: `notification_opened` would
  say when someone leaves. The page it opens counts one view as any opened event does, with the source `saved`. As `notice` it would stand out, and it would add to a host's
  notice numbers for a notice we never sent.
- **A merged event keeps its time.** The server answers the old id with the event it was merged into, and the sync moves the time there. The server moves the plans within about
  30 seconds of the merge. If the phone reads Saved in between, the time is dropped.
- **The event page is two parts,** down to the ticket and after it. The scroll view's `maintainVisibleContentPosition` holds the part the finger last touched, so a card that comes in above
  "I'm going alone" does not push it away. The phone does it in the same frame as the change. A correction from `onLayout` would show the jump first. Not tried on a phone in this change.
- **Permission is asked at most once from the card,** on "Remind me then". After that the way is the phone's settings, as on the Notifications page. Both use `usePushPermission`.
- **The calendar is a link.** Google's form needs an end, so an event without one gets an hour there. The iPhone opens `/e/<slug>.ics`, the file the site has. Neither was tried on a phone in this change.

## 2026-12-28: a holiday break is a filter and a card, on the phone only

What it does is in `docs/product/guide.md`, and the evidence in `docs/product/feature-options.md`. No route, table, notice or web page.

- **The breaks are a checked-in list,** `packages/contract/holidays.ts`, next to the other dated fact, `LAST_TRAIN`. The source is the Telangana list for 2027. The page that prints it has
  wrong weekdays, so a test works out every run of three days off from the dates and compares. The feature goes quiet by itself after the last break, as the last train's time does.
- **Optional holidays count,** which matters for Dasara only: without 8 October the break would be two days. **Bakrid does not,** although 15 to 17 May fits. Its day is known about ten days
  before, we would name the break 21 days before, and a shift of one day leaves no break.
- **The break is a value of `when`,** its slug, so counting, the empty list and "Back to" work as they do for a day. A choice holds for the day it was made on, so one of a break that
  is over falls back to Home's own choice at midnight, as a past day does. Nothing is stored.
- **The card looks past an area and a price that Home remembers,** like the prompts. It asks about Hyderabad, and a tap lists the whole city, so the count on the card is the count of the list.
- **A collection wins whatever time Home opens on.** From 14 days before the break a collection with a day in it has its card on this weekend and the next 7 days too, where other collections wait
  for their days. Otherwise the holiday card would hide the picks a person made for those days. It needs no 3 events, and it shows under an empty list, as the holiday card does. Any shared day is enough.
- **The card is left out when its events are the list already,** as on a Saturday inside a break from Friday to Sunday. It compares the events, not the filters, because the two have other names for the same days.
- **The card says "listed", not "on",** because the event page then says to check that the event is on.
- **The card is held by its slug** (`useHeld`), so an event that starts or a list that is read again does not move the rows. Its count and days are always those of now. It goes at once when nothing is left of the break.
- **"Check with the host" needs a way there:** a WhatsApp or Instagram booking link, or the host's Instagram on their page. Every other event says to check the listing.
- **No new usage event.** A tap sets a filter, which `filters_used` counts already by the name `when`, after a yes to usage data. It does not say which card or break it was.
- **The city has no disc.** The disc of `LitBadge` has the fill of the slip and cannot be seen on it. The size and the title's lines at 360 and 390 dp were checked in a browser drawing with the app's font and icon.
- **Not seen on a phone in this change.** The Storybook stories are `screens-home--holiday-break`, `screens-home--sheet-holiday` and `screens-event--holiday-break`.

## 2026-12-29: Lamakaan's programme, from its own feed

The rules are in `data-model.md`, 6.3. The numbers are from the feed of 29 December: 21 events, all read.

- **Its own page wins over every other copy.** It has a trust tier of its own, above Luma and Communitie too, because the venue decides the room and the hour. It decides the
  title, the time, the room and the words.
- **Who states the price also gets Book, the picture and the credit.** The feed has no price. When AllEvents sells the evening for Rs 100, or Luma has a free sign-up, the event takes the price,
  the link and the picture from that listing together, whatever the sources. A price beside a page that sells nothing would send people to a dead end, and a picture credited to the wrong
  site is false. The costs: a poster is not borrowed from a copy that states no price, an event sold elsewhere shows the seller's picture or none, and a Luma sign-up that shows no price
  (one that needs approval) leaves Book on Lamakaan's page.
- **"Free" with no amount is not borrowed.** Communitie's adapter says free when the API gives no price. That stays as it was for Communitie's own events and no longer reaches any other.
- **Open: Lamakaan's events are not booked.** The feed has no booking field and `llms.txt` says there is no charge to come in, yet all 21 events show "Book on lamakaan", read aloud as
  "opens the booking page", and a tap is followed by "Did you book?". Someone may look for a booking that does not exist. The way into a workshop can also be in the part of the
  description after our 400 characters, and the app does not show the description of an event with a Book button. This change has no UI. The follow-up: for a source with no
  booking page, a neutral action such as "See it on Lamakaan", the description on the page, and no "Did you book?".
- **The label goes before the title, as our word for it.** The kinds were written down by hand first, then compared:

  | Rule | Right of 21 |
  |---|---|
  | The label as it is, by the word rules | 14 |
  | Title first, then the label through a list | 20 |
  | The label through a list, then the title | 21 |

  As it is, "Movies" and "Meeting" say nothing, "Photography Book Launch" is a workshop and every open mic is comedy. Title first makes the launch of "The Light Craft" a craft
  workshop. One event stays `other` on purpose: an open mic for all art forms. The list was made on these 21, then given the plain words for the other kinds
  (concert, dance, exhibition and so on). A label it does not know leaves the kind to the title.
- **An open mic at Lamakaan has no Open mic tag** unless its title says so, because a label that makes the tag also makes it comedy.
- **No host but Lamakaan.** A host becomes a public page with a name. We cannot tell a person from a club by the name, and we do not guess.
- **The venue row is "Lamakaan".** A site that writes "Lamakaan, Banjara Hills" makes another row, as before. Dedupe and the change notices take the two as one place.

## 2026-12-29: a review queue for hosts' posts, read by plain rules

Decision. The operator pastes a host's post, plain rules read the facts out of the caption, and a person approves, edits or rejects them
(`src/ingestion/posts.ts`, `src/ingestion/caption.ts`, `src/admin/posts.ts`, the admin's To review page). Nothing is public before that.
The Instagram reader calls the same `addPost` (next entry).

- **Rules, not a model.** Hosts write very regular lines: a calendar emoji and a date, a clock and a time, a pin and a place. A rule can be
  tested, costs nothing and cannot make a fact up.
- **chrono-node 2.10.3 was tried on real captions and refused.** With day-first order it reads "November 22" as the year 2022, it
  reads "2D" and "night" as dates, and it never joins a date to the time on the next line. The joining is most of the work, so the library would
  have added a dependency and its wrong dates without saving the rules.
- **Measured on 96 posts of eight public host accounts**, against answers written down by hand before the reader ran. The rules were then
  tuned on the same posts, so a new host will do worse. The captions are other people's words and are not in the repo.

  | Fact | In the captions | Right | Missed | Wrong |
  |---|---|---|---|---|
  | Day | 41 | 40 | 1 | 0 |
  | Start | 23 | 22 | 1 | 0 |
  | End | 20 | 19 | 1 | 0 |
  | Venue | 40 | 36 | 4 | 1 |
  | Price | 8 | 6 | 2 | 0 |

  None of the 59 posts with no date got one. The missed start is a camp from one afternoon to the next morning, which is a range of days on purpose. The
  wrong venue is the pin of a neighbourhood on a photo that announces nothing. The two missed prices are early bird prices, left out on purpose.
  The title was not measured, because a person corrects it.
- **A missing fact beats a wrong one.** A person who sees an empty field looks at the post. A person who sees a filled one may not. So a weekday
  that does not fit its date, a range of days, two times, "8-12 PM", midnight, and a post that speaks of a changed date all leave the start empty
  and say why. So does a time that may belong to another day on its line, to the doors or to the day the sale opens. Two prices, or one for
  couples, students or early birds, leave the price empty. A link is taken only when its site or the words before it speak of booking, because a
  menu taken as the booking page would put Book where "I'm coming" belongs.
- **What we read is not stored.** It is worked out on each read, so a better reader helps the posts already waiting. The caption is kept as
  pasted, and no picture is kept.
- **The post is its own record.** It holds its state and when it was decided, and `post_event` holds which events came of it. So there is no
  `operator_action` row.
- **"Maybe listed already" is looser than dedupe** and only tells. It takes a like title (dedupe's 0.82, or one name inside the other) or a like
  venue (0.75, where dedupe asks 0.80) on the same India day. Dedupe never merges an event added by hand, so the person is the only check.
- **An event added by hand can have a booking page.** Many of these hosts sell through a form, Luma or their own site, and "I'm coming" would be
  wrong for them. `hostLinkFrom` takes any https page, `hostApp` decides between the two as it does for every event, and the event has no source to
  name, so Book names the page (`linkName` in `src/web/queries.ts`).

Not done: reading pictures or video, reasons for rejecting, bulk actions, editing or deleting a stored post, notices.

## 2026-12-29: hosts' Instagram posts are read through Treg

Decision. Once a day, and when the operator presses Read now, `src/ingestion/instagram.ts` asks Treg (treg.to) for the newest posts of each
Instagram account on our list, and puts the ones that may announce an evening on the admin's To review page. A person still approves each one.
The owner chose Treg knowing the two risks below.

- **It goes against Meta's terms.** Treg is a paid scraping API. It collects from Instagram without Meta's permission, and Meta's terms do not
  allow that. Meta can block Treg, or object to us. We send no Instagram login of ours, so no account of ours can be blocked for it.
- **Treg is an early service.** It can change its answers, raise its price or stop without notice. So a changed answer is a failure that
  the admin shows, never "no posts", and pasting a post by hand works without it.
- **Why not Meta's Business Discovery for now.** It is the allowed way to read another business account's posts. It needs a Meta app, a business
  account of our own connected to a Facebook page, and Meta's review, and it does not read personal accounts, which many small hosts have. Treg
  needed a key. Business Discovery stays the way to go once the page has shown its worth.
- **How to switch.** Only `fetchPosts` in `src/ingestion/instagram.ts` knows Treg. Write another one that gives the same posts (link, owner,
  caption, moment). The list, the rules, the timer and the page stay. There is no provider interface, because there is one provider.
- **What it costs.** One call per account a day, about $0.0009 each and 1.5 seconds, measured on 29 December 2026. A name that does not exist costs nothing. An
  account read in the last 20 hours is not read again by the daily run. A timeout is not tried again, because Treg may have charged for it.
- **Which posts wait.** One that announces a day that is not over. Also one whose day the rules could not settle, when it is at most 14 days
  old and the last day it can mean is not over, because a person can tell and a missed evening is silent. That is a wrong weekday, a month
  alone, several days that have begun, a day beside words such as "register" or "offer", and, on a line with a time, a loose day such as
  "on Sunday", "this weekend", "New Year's Eve" or "03/01". The rest is
  counted, not stored, so a better caption reader finds it on the next read, as long as it is among the 12 posts of an answer.
- **The same words again.** Hosts repost a caption word for word several times a week. The same words for the same days wait once, whatever a
  person decided about the first. Only the days still to come are compared, so a series does not come back after each of its dates. "This Saturday" a week later is another day, so it waits again. When the words give no day at all, they are
  one announcement for a week.
- **Another post about an event we have.** On the first real read one flea market had seven different captions for one day, and a host may post
  daily until then. Once a person has made an event from one of them, a post of that host with the same place, day and start is left out. A new
  time or place, one more day, or words about a change still wait. The cost: a second session at the very same place and time is left out too, and
  must be pasted by hand.
- **A post made with another account is kept under its owner.** The owner wrote the words, the link opens the owner's post, and the answer is the same
  whichever of the two accounts we read first. The operator can correct the host in the form.
- **What we keep.** The account's name, when it was added and last read, and why the last try failed, in our own words. Of a post, what the
  operator would have pasted. No picture, count or raw answer. A caption often holds a host's phone number, and it reaches only the admin.

Left out: pictures, posters and video, a model, a second provider, cost tracking, a schedule per account, finding hosts by itself, notices, and deleting
old posts. A post that only says "every Sunday" names no day, so it is left out and has to be pasted. So is one that says "Sunday" or "this weekend"
with no time on that line.

## 2026-12-30: Meta's Ad Library is searched through Treg

Decision. After the accounts, `read-posts` asks Treg for the ads that match 24 searches, such as "pottery workshop hyderabad", each about once a
week (`src/ingestion/ads.ts`). An ad with a day to come waits on the To review page like a post, and its advertiser goes on a list there, for a
person to follow on Instagram or to leave. Nothing is published or followed without a person.

- **The plan was to search by hand.** The Ad Library's terms and its `robots.txt` bar automated reading. The owner chose Treg all the same,
  knowing that it collects against Meta's terms. It is the risk of 2026-12-29 a second time: Meta can block Treg or object to us. No login of ours is used, so no account of ours can be blocked for it.
- **How to stop it.** Empty `SEARCHES` and release, and the accounts are still read. Removing `TREG_TOKEN` stops both. The rows stay until someone
  deletes them (`docs/technical/data-map.md`).
- **What it costs.** Nothing. Treg gives about 30 of these calls a day, so there are 24 searches, and one that failed is tried the next day.
- **One set of rules.** An ad goes through `takePost`, the reader's own rules for which day counts and what is a repeat. Two things differ. The
  same advertiser runs the same words under several headlines, so an ad is a repeat when three quarters of the shorter text are the same from its start and
  the day, the start and the place did not move. And a host found in ads has two names, its page's and its Instagram name, so both are looked up.
- **"Tomorrow" is not a day in an ad.** An ad runs for days, and we know its start only as a day in California, which can be the day before in
  India. So "today", "tonight" and "tomorrow" leave the day empty and say why, and so does "this Saturday" when the ad began on a Friday or a
  Saturday. A person fills it.
- **A tour names other cities.** Searches for comedy and live music bring touring acts, and a wrong date is worse than a missing one. When an ad
  names another large city, a day counts only by its own line: of several days one whose line says Hyderabad and no other city, without its
  hour, and a single day unless its line is about the other city. The card says to check. The rest are in doubt.
- **A no is to the advertiser.** It covers every page with the same Instagram name and hides their waiting ads. The ads stay in the table, so the
  undo brings them back.
- **Which Instagram name is the advertiser's.** The address of the page, the ad's links and its text can each hold one, and none is safe by itself: an ad
  run together with another account has that account's address and links, and hosts tag guests, venues and ticket sellers. So a name from the first two
  counts only when it starts with the page's name, or is made of its first word and others of it. After a page's one word the word has to end, so
  "Aura" does not take "restauranthyd" or "aurangabad.food". A name in the text has to be the page's name and nothing else. The rest
  stay empty, and a person types the name. A wrong name would have us read a stranger.
- **Measured** on 14 real answers of 30 December 2026 (232 ads, 208 of them different): 44 wait, 104 advertisers are on the list, 32 of them with an Instagram
  name. Reading each of the 44 against its ad found three faults in the caption reader, now fixed: "₹900 from 1 January" was taken for the day of the
  event, "11 PM to 3 PM" filled 11 PM, and "600.00 INR" was read as free. No wrong day is left among them. One venue is wrong (a school's own name behind the pin), and
  some give only a neighbourhood.
- **What we keep.** Of an advertiser the name, the Instagram name, one ad's link and 160 characters. An advertiser can be a private person and an ad
  can hold a phone number; both reach only the admin. No picture, raw answer, likes or spend. Of an ad that waits, its words and where it leads.

Left out: a model, pictures and video, editing the searches in the admin, a score or a list of words against noise, reading Facebook pages, a second
timer, and cost tracking. Most advertisers are noise, and a person says no once.

## 2026-12-30: fewer cards and better names on the To review page

The first real run left 61 cards, 19 posts and 42 ads. More than half had a wrong title, and one flea market filled ten cards.

- **The name of an event** is still found by plain rules (`readTitle` in `src/ingestion/caption.ts`), in this order: a line that is a name, a name
  inside a sentence ("Join us for ...", "comes The ...", "New Year's Eve at ...", capitals with an event word or a year), who is coming live, and else
  the first sentence. Three or more lines in a row that start with an emoji are what the evening has, so none of them is its name. A date, a price,
  "is back" and the city are cut off the end. We measured on the 61 captions, with every third one held back until the rules were written. A name that stands only in a
  hashtag or a link is not read.
- **A place in a sentence** is taken only when no line marks one: after "at", with a place word in the name or an area behind it. Two such places
  give none and a warning. A sentence about tickets, a pickup, an offer, thanks or where somebody works gives none, and nor does a caption that says
  the place comes later.
- **One decision for one event.** When a person is done with a post, the waiting posts of that host with the same place, day and start are rejected with
  it (`rejectListed` in `src/ingestion/instagram.ts`), and the page says how many. It is the rule that already left out new posts, with one difference:
  the day, start and place are those of the events that were made, so what the person corrected or left out takes no post with it. A post that repeats
  or gives any other time, even one we cannot read, stays. They become `rejected` and
  need no new state, because "Put back" under Decided is there already. A post put back can go again when the person approves another post of that host about the same
  event. An event that is taken down does not bring the others back by itself. The cost is the one of 2026-12-29: another session at the very same
  place and time goes too, so look at the names under Decided when the number is a surprise.
- **An ad for another town** gets a warning and still waits. Searches match any word, such as the home city of a band. The warning comes when the ad
  gives a place and its line names another large city (`OTHER_CITY`, the list we had for tours) and not ours. It also comes when no line for the
  place, the day or the title names Hyderabad or an area, and nothing says "in Hyderabad", ", Hyderabad" or has it in the link.
  There is no list of smaller towns. A farm stay in the hills gets it too, and that is right: a person should look where it is. A post has no such warning, because
  we chose its host.

Left out: a model, a score, learning from what a person corrects, and editing the rules in the admin.

## 2026-12-30: hosts send us an event with no account

Decision. `/list-your-event` takes the words of a post, a link and the host's name, shows what our reader finds, and puts the post on the admin's
To review page (`src/app-api/hostPosts.ts`, `src/web/site/ListYourEvent.tsx`, `sendPost` in `src/ingestion/posts.ts`).

- **One form, and the words are the only source of facts.** A host corrects by changing the words and reading again. A field for each fact would
  give two answers to every question, and the admin would need rules for which one wins.
- **No account and no contact field.** The link they give is how we check the details and how we reach them. A phone number or an email would be
  one more thing to keep. The cost is that we cannot tell them what happened, so a private page does. Its address is a random UUID, and whoever has it can read the page.
- **No captcha.** A trap field, a check that our own page sent the form, limits by address and in all, and at most 100 waiting
  (`rate.hostRead*`, `rate.hostSend*` and `hostPostsWaiting` in `src/social/model/tunables.ts`). OWASP's sheet on bots calls rate limiting the
  foundational control. The limits in all mean that somebody with many addresses can close the page for an hour, or for a day once 60 are sent.
  Nothing else stops with it.
- **`#sent-<code>` in the address.** `post.url` is unique, and the reader of Instagram skips an address it knows. Without the mark a stranger could send
  a real post with false words and keep the true one out. For the same reason a sent post counts among a host's posts only once a person approved it (`postsByHost`).
- **No script.** Plain forms, because the page is opened inside Instagram and WhatsApp. The focus moves by `autofocus` to what the page was drawn again for.
- **No PostHog** on these pages: it would see the pasted words and the private address.

Left out: fetching the link, posters, marked words, a message to the host, accounts, and a list of what differs from the words.

## 2026-12-30: an invite with a name keeps the names out of our reach

Decision. "Ask someone along" takes an optional first name, and its link becomes `/i/<event>#to=<name>&from=<name>`. The page there is the event's
page under a card that turns over (`src/web/site/Invite.tsx`, `src/web/site/inviteCard.ts`, `packages/contract/inviteLink.ts`).

- **The names are after the `#`.** A browser never sends that part, so no name reaches our server or its logs. A query would have given us both names, with
  a notice, a retention rule and a deletion path for each. The cost is that the preview in a chat cannot say the name.
- **No PostHog under `/i/`**, whatever is at the address, the 404 included: it reads the whole address in the browser (`INVITE` in `src/web/index.ts`).
- **One rule for a name, printed.** `inviteName` and `readInvite` refer to nothing outside themselves, and the page prints their source, as the theme script does.
  `readInvite` takes `inviteName` as its second argument, so the rule is written once. Letters and marks of any script, so no digit, web address or emoji shows.
- **The app does not claim `/i/`.** A friend who has the app would otherwise land on the event with no invite. "See the invite" opens the browser tab too.
- **The card is CSS, not a picture or a canvas.** The page works without JavaScript and says "You" then. The engraved lines are one SVG mask, about 11 KB before compression, on this page only.
- **The card has the site's mark**, the crescent, and not the app's T, because the header above it has the crescent. Both are the T since the entry below.
- **The file is `inviteCard.ts`**, not `invite.ts`, because a Mac's file system does not tell `Invite.tsx` and `invite.ts` apart when an import has no extension of its own.
- **`noindex`, and not in robots.txt.** A crawler has to be able to read the page to see the `noindex`.

Left out: a drawn preview, a count of opened invites, a No button, several names, and a word filter.

## 2026-12-30: the site wears the app's look

Decision. The public site and the map take the app's name, mark and colors. An invite, a host's form and the picks are now the first thing
most people see of us, and an orange invite on a green page looked like two companies.

- **One name.** `SITE_NAME` in `src/web/config.ts` is the only place the site's name is written, and `test/brand.test.ts` fails on a second one in
  `src/web`. The privacy notice and the terms are the exception: they are the app's own words, with a version, shared through the contract, and a
  new name there is a new version. The repository, the admin, the calendar entries' ids and the takedown address keep `hydsocial`.
- **One mark.** `src/utils/markShape.ts` repeats the app's geometry, because `src` and `apps/mobile` may not import each other, and a test holds
  the two together. The admin's favicon is the same file, so it changed too. Nothing else in the admin did.
- **One new token, `signal`.** `primary` was both the button and the link. The app has ink for the first and orange for the second, so no single value
  would do. Links, the selected venue's ring, the location dot and its circle moved to `signal`. Everything else kept its token.
- **A control that is on is ink, not orange.** That is the app's selected chip. The map always has three of them on screen, and in
  orange the page would never be at rest. The focus ring is ink for the same reason, and it is the stronger contrast.
- **The basemap is unchanged.** Its land beside the ivory does not look green, in light or dark.
- **The calendar's name** was `hydsocial-<feed>-30d` in a subscriber's calendar and is now the site's name and the feed.

Left out: the app's display face (the site does not serve it), a web manifest, and a new icon.

## 2026-12-30: the website opens on events

Decision. The listing pages show events first, by day and with pictures. The filters are behind one control. The design is in `DESIGN.md`, Listing.

- **No script.** The form is a `<details>`, and each filter that is on is a link to the address without it. `listingHref` in `src/web/viewLinks.ts`
  writes every such address from the filters, so the quick choices, the links and "Clear filters" cannot disagree.
- **Filters stay when a quick choice is tapped.** The links used to drop them without a word. Someone who looks at comedy and taps Tonight wants comedy tonight.
- **Only what is still to come.** `/today` at 9 pm used to open on the morning. `stillToCome` in `src/web/queries.ts` starts a page's list at this
  moment, and the sitemap uses it too. The JSON API and the calendar feeds still give the whole of today.
- **From without To** counts its days from From, in the pages, the API and the feeds. It counted from now, so a From more than a week ahead gave nothing.
- **Its own grouping by day**, `src/web/site/days.ts`. The map's `groupEvents` takes venues with a distance and builds its own rows.
- **A list ordered by distance has no days.** Only an address with `lat` and `lng` gives one. Its rows say their date.
- **A picture that fails shows the icon, with no script.** Chrome draws its broken mark in an image that has a width. The picture is sized by its
  least and largest width, and then nothing is drawn. So there is no `width` or `height` on it. The box around it has a fixed size and nothing moves.
- **`/today`, `/tonight`, `/this-weekend` and `/free` always answer 200**, with `noindex` while empty, because our own row links to them. The pages of an
  area, a kind and a venue keep the 404: only the sitemap links to those, and it leaves out the empty ones. A venue's own form can ask for
  what it does not have, and then it answers 200 with "No events match these filters."
- **Weight.** A page with 150 events went from 99 KB of HTML to 154 KB, and from 10.6 KB to 12.7 KB compressed. The pictures are not in that.

Left out: search on the listing, more than 200 cards, and a count beside each day.

## 2026-12-30: the website's event page leads with the picture and says what its button does

Decision. An invite, a shared link, the list and the map all end on `/e/<id>`. It was a table with "View source" on its main button. It now has the
app's order and words. The design is in `DESIGN.md`, Event page.

- **"Book on" for every page that is not WhatsApp or Instagram**, as in the app, with the name `linkName` gives the credit. `siteName` in
  `src/web/map/model/format.ts` writes it, for the map too, so both say "AllEvents". An event that an agent found is named by its page's
  address, because "agent:grok" means nothing to a reader. The API gives that name as well.
- **One link that moves, not two.** The bar at the foot of a phone's screen is the button itself. A `view()` timeline on its place in the page
  switches `position` when that place has left the screen. A second, hidden link would have to be kept from screen readers and the keyboard.
  Checked in Chromium. Where a browser has no scroll timelines the button stays where it is.
- **What else is on** is `loadMoreEvents` in `src/web/queries.ts`: one query for the host's dates on `idx_event_active_organiser`, and only when that is
  empty a second one for the same evening on `idx_event_active_starts_at`. With 5,000 events either takes under a millisecond.
- **Member reviews stand above what else is on**, because they are about this event.
- **A missed last train is never folded away.** The lines about a ride stay in view whatever the rest does (`test/sitePages.test.ts`).
- **The end time is still only in Getting home.** The page never had it elsewhere.

Left out: sign-in, saving, a map in the page, and any script.

## 2026-12-31: what the security audit changed

Decision. An audit of the whole stack before the first deploy found 18 things. Each is fixed or written down here.

- **One address cannot use up the day's sign-in codes.** `otpPerIpDay` is 60, under a third of the cap of 200, and one IPv6 /64 is one address
  (`limitAddress`). The price is a carrier's shared address with more than 60 new sign-ins in a day: the 61st waits until midnight. Several
  addresses together can still end sign-in for the day. Keeping some codes for members only was turned down, because the answers would then
  tell a stranger which numbers are members.
- **The cap counts codes that are still being sent**, in memory (`codesInFlight`), because one process serves the app. A burst could pass it five times over.
- **A stranger who knows a number cannot use up its owner's tries.** The limits of 3 and 10 are per number and address, with 20 a day for the number
  from everywhere. Only the address that asked gets the challenge back inside the 30 seconds; another one waits them out and then gets its own. Still
  open: a stranger with two addresses can use up the 20, and a new code sent to a number cancels the one before it, whoever asked. Members who are signed in feel neither.
- **A host's rating counts people.** The rollups of a host and of a series, and the newcomer bar, take each member's newest visible review.
- **Searches stop at 500 a member a day.** Their rows and log lines name nobody, so the operator could not have found who fills the disk.
  The map's search log needs no sign-in, so there one address stops at 2,000 a day. Many addresses together can still add rows.
- **Deleted rows are overwritten** (`secure_delete` in `openDb`). SQLite leaves the old bytes in the file, and each backup would have copied them. It was
  done before the first deploy, so no `VACUUM` is needed for older rows. A rare copy can stay in an index page (`docs/technical/data-map.md`, Backups).
- **`search_log.opened_event_id` stays**, because the Searches page needs it. The notice (version 2027-01-01) no longer says that a day's code can never
  lead back to a person. It names OpenFreeMap, and the deletion list has the counts, the searches and the operator's records.
- **The Expo token waits behind an approval.** A waiting run holds its concurrency group
  (https://docs.github.com/en/actions/concepts/workflows-and-actions/concurrency), so a newer push cancels a preview update that still
  waits. eas-cli is installed in a step of its own without the token. `npm install --before` holds the whole tree to versions 14 days old
  (https://docs.npmjs.com/cli/v11/using-npm/config#before), which `bunx` does not do, whatever `bunfig.toml` says. With
  `--ignore-scripts`, `eas --version` and the help of `update` and `build` ran on 2026-12-31. A dev dependency would be locked as well, but puts about
  90 packages into the workspace. A GitHub environment holds the secret until a reviewer approves
  (https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments).
- **Staging's user is kept off production's ports** by an owner match in ufw's own rule files. A password for the admin would have closed 3001 only.
- **No script policy on the website yet**, only `nosniff` and `frame-ancestors 'none'`. A policy needs hashes for our own scripts and a trial with real map
  tiles and PostHog. No open hole was found that it would close.
- **Android does not register with Google's push service on the first start** (`firebase_messaging_auto_init_enabled` is false,
  https://firebase.google.com/docs/cloud-messaging/android/get-started#prevent-auto-initialization). Checked in the config plugin's output only. A phone still has to show
  that a push token comes after a yes.
- **The event agent gets no keys of ours.** It is not confined to its folder yet (`docs/technical/runbook.md`, The event agent).

## 2026-12-31: what the speed audit changed

Decision. Past events, attendance, reviews and clicks are kept for good, so what reads them all gets slower every week. The audit found seven
such queries and faults. Each is fixed. Measured on the dev box with 25,000 events (about 4,100 listed and to come), 7,500 reviews and one member with
2,000 stamps, one request at a time, median:

| | Before | After |
|---|---|---|
| `/` | 163 ms | 27 ms |
| `/c/comedy` | 134 ms | 17 ms |
| `/map` | 93 ms | 69 ms |
| `/api/map` | 46 ms | 23 ms |
| `/api/events` | 24 ms | 1 ms |
| `/e/<id>` | 14 ms | 2 ms |
| an address that is not there | 9 ms | 2 ms |
| `/sitemap.xml` | 169 ms | 36 ms |
| the passport | 2.9 s | 9 ms |
| an idle pass of the ticker | 194 ms | 95 ms |

- **One rule for "still to come"**, `toComeSql` in `src/catalog/listability.ts`. It was written out in seven places, and `/tools/list_venues` had left out
  an event with only a date on its own day. It starts with a plain lower bound, because SQLite cannot look an OR up in an index. Saved events
  and reels used `>` where the lists used `>=`. They now use `>=` too, which differs only in the very millisecond an event starts.
- **A sync takes the write lock before it reads.** Before, one page view written at the wrong moment failed the whole run with
  `SQLITE_BUSY_SNAPSHOT`, and the site stayed as it was for six hours. The two notice passes and the WhatsApp webhook do the same.
- **"I went" stops at 200 a member a day** (`attendPerMemberDay`). Past events stay listed, so nothing else ended a loop.
- **A host's rating starts from the host's events**, on two new indexes of `event` that hold every state. A bound on active events was turned
  down: it would drop the reviews of events that were delisted or merged.
- **The JSON API has no indentation.** The phone unpacks and parses about 30% less for Home.
- **`test/queryPlans.test.ts` reads SQLite's plan** and not a clock, so it cannot fail on a busy machine.

Left as it is: the ticker's check for changed events (44 ms of a pass) reads every plan ever made, and `/map` spends most of its time drawing its list.

## 2026-12-31: what the reliability audit changed

Decision. The audit looked for things that break with nobody told, and things that take others down with them. The table of what breaks, who is
told and how fast is in `docs/technical/runbook.md`.

- **Production does not start without `OPERATOR_ALERT_WEBHOOK_URL`.** Every alert depends on that one setting, and without it they went to a log.
- **A source that keeps us waiting costs its own source.** `limitedFetch` in `src/utils/http.ts` gives a request 30 seconds with its body, a source 20 minutes and
  an answer 20 MB. Before, one page that never answered took 5 minutes, and four of them ended the run for all sources. The 20 minutes come from
  District, the longest: at its limit of 250 pages it pauses for 5.4 minutes, which leaves 3 seconds for each page. A deadline of 8 minutes was turned
  down because it would cut that run when the site is slow and healthy. District stops asking listed events' own pages after 3 failures in a row. The unit's limit is
  150 minutes, which holds seven sources at their worst. BookMyShow and the agent bound themselves (`ownLimits`), because a missing fetch means
  curl to the first, and the second can run for 15 minutes before it asks for a page.
- **One alert for a stale source, not one for each way to fail.** `staleSources` asks when each source last had a good sync that was stored. So it covers
  a site that changed, a block, a run that was killed and a timer that is off. 13 hours is two missed runs. An alert from the unit was turned down: it
  would not see a timer that is off, nor a run in which one source failed.
- **A run in which every source failed is a failed run** and exits 1, and a run stopped by systemd is closed as failed, so it blocks nothing.
- **A source that lost half its events at once can delist again after 28 runs that agree**, a week. Seven were turned down: that is under
  two days, and a parser that lost half its events with a steady output would then take the rest off the site.
- **A page that throws is an alert**, and a release checks `/` as well as the health check. The answer's text is what Bun gave before.
- **The log says where, never what.** `where` has up to three of our own stack lines. The message stays out, because it can hold a member's data.
- **A merge brings the operator's work along** when the event that stays has nothing there: the host, the series when both end with one host, the note, and the
  line on finding the host when it is the same door. What the event that stays has is never changed. So when the two had different hosts, the series and
  the host of the one that goes are not carried. A reel leads to the event that stays, through `merged_into`. A member's "tell the host" goes along when the host does.
- **An answer with a category this app does not know is "other"** in the contract's responses, and an unknown answer of a host is none. Requests are
  as strict as before. This only helps builds that have it, so it is in before the first one.
- **The timers wait while a release runs**, because a sync opens `current` and migrates production's database.
- **Caddy waits 10 seconds for an app that restarts** (`lb_try_duration`, https://caddyserver.com/docs/caddyfile/directives/reverse_proxy#lb_try_duration).
  A connection that failed is always tried again, a POST too. Litestream's `heartbeat-url` is at https://litestream.io/reference/config/#heartbeat-monitoring.
  Neither program is on the machine this was written on, so neither file has been run.
- **The server runs with `NODE_ENV=production`**, for React's production build. With 400 events here, `/` takes 3.7 ms instead of 5.3 and `/map` 5.3 ms instead of 8.6 (median). The pages are the same to the byte.

Left as it is: nobody is told when the reader of hosts' posts fails, because the admin's page says so and posts can be pasted by hand.

## 2026-12-31: a game for the table keeps its state in the address

Decision. `/table` is a game for three or four phones (`src/web/table/`, `src/web/site/Table.tsx`; what it is for is in `docs/product/guide.md`).

- **A number is the whole state.** The table number and the round seed a small generator, so four phones get the same puzzle with no row, no socket and no script.
  A right answer is checked on the server, and anyone who edits the address only skips ahead.
- **Tries that keep the rules, instead of a puzzle built by rule.** `draft` draws eight true facts and throws them away unless the four cards leave one
  answer, no three do, and paper is enough. A round takes 0.1 to 0.2 ms at the median and 1.5 ms at the 99th percentile on the machine this was written on.
- **The test reads the words.** It parses each printed fact and checks it against all 576 ways to seat four people, with a solver of its own, so a mistake in the module cannot hide in its test.
- **The hint names where to start and not what is found.** It is the first line of one shortest way through, so it always helps and never gives a fact away.
- **`toqr` 0.1.1 draws the code.** MIT, no dependency of its own, published in February 2026, and already installed through Expo. Its level has to be passed: left out, it was not M.
  Our test decodes the printed code. A hand-written encoder would have been about 300 lines.
- **The invite's paper is shared, not copied.** `tableCss.ts` starts from `inviteCss()` and takes away the stub, the bites, the lean and the turn.
- **No PostHog under `/table/`.** Its page views and clicks would be a record of tables and of what was tapped.
  The same address would reach PostHog as the referrer of the next page, so every answer under `/table/` has `Referrer-Policy: no-referrer`.
