# hydsocial

Bun + TypeScript + bun:sqlite aggregator of Hyderabad events. Sources are
fetched into SQLite by `sync`, then `serve` publishes the listing, JSON API and
calendar feeds from that file.

Docs are in two folders: `docs/product/` (what we build and why; start with `decisions.md` and `guide.md`) and `docs/technical/` (how it is built; the target schema is `schema-target.md`). The product launches as the community event guide; go-together is parked (see "Parked: go-together" below and `docs/product/go-together.md`).

UI work on `/map` follows `DESIGN.md` (tokens in its front matter, rules in its
sections). Change `DESIGN.md` first, then the code.

## Commands

- `bun install` (Bun workspaces, hoisted linker; `minimumReleaseAge` in `bunfig.toml` refuses versions younger than 14 days)
- `bun run check`: `check:server` and `check:mobile` side by side (`bun run --parallel --no-exit-on-error`, so every failing part reports). `check:server` is the typecheck (the four server projects, `packages/contract` and `apps/mobile`), `bun run lint` (Biome lint and format), the DESIGN.md lint, unit tests and the dependency rules (which cruise `apps/mobile` too). `check:mobile` is `lint:mobile` (ESLint in `apps/mobile`) and `test:mobile` (Jest). Each half runs its own parts side by side too, and `bun test --parallel` spreads the unit test files over worker processes. CI runs it on every pull request; the git hooks do not.
- `bun run secrets:scan`: gitleaks over the working tree (`gitleaks dir --redact .`). The pre-commit hook also runs `gitleaks git --staged --redact` on what is staged.
- `bun run lint`: `biome check .` (it covers `apps/**` too). `bunx biome check --write .` applies formatting and safe fixes.
- Git hooks (lefthook, installed by `bun install`): pre-commit formats the staged files and scans them with gitleaks. That is all, so commits and pushes stay fast. `bun run check` and `bun run e2e` run in CI on every pull request; run them locally when a change needs it. CI keeps only jobs that finish in about 5 minutes: the native builds, Maestro flows and visual capture are `mobile-device.yml` and the cold builds `mobile-canary.yml`, both started by hand. Never bypass the hooks with `--no-verify` or `LEFTHOOK=0`; fix the failure.
- Toolchain note: `bun run` puts `node_modules/.bin` first, which holds Bun 1.4.3 (installed as a peer of `bun-plugin-tailwind`), while a bare `bun` may be older. The two bundle the map differently (chunk splitting), so bundle sizes and the budget tests are measured under `bun run`; use `bun run check`, not `bun test`.
- `bun run e2e [specs]`: Playwright (headless Chromium) against a fixture server on a free port with a seeded SQLite file; the basemap is stubbed, so no network. Needs `bunx playwright install chromium` once. Specs live in `e2e/` (the same run also starts the admin on a second port). `SHOTS=shots/<name> SHOTS_LIVE=1 bun run e2e e2e/shots.spec.ts` takes the screenshot matrix with the real basemap. Screenshots never go in git (`shots/`, `docs/screenshots/` and PNGs under `docs/technical/review/` are ignored): attach them to the PR. Removing them took a history rewrite on 2026-12-03; a spec that waits on a later migration slice is `test.fixme` with the slice ID.
- `bun run sync [--sources communitie,luma] [--db <path>]`
- `bun run serve [--port 3000] [--db <path>]`
- `bun run src/cli.ts geocode [--db <path>] [--limit n] [--dry-run]`: upgrade pending and approximate venues to a real point via Nominatim (1 request per 1.1 s).
- `bun run admin [--port 3001] [--db <path>]`: internal console (see `src/admin/`). Listens on 127.0.0.1. A non-loopback `ADMIN_HOST` is refused unless `ADMIN_TOKEN` is set, and then every request needs `Authorization: Bearer <token>`.

## Writing code here

These hold for every change. The checks below enforce most of them; the rest are review rules.

- **Read first.** This file, the module's code and its tests, and `DESIGN.md` for any UI work. For a library API, look it up with the `ctx7` CLI before writing the call; do not code from memory.
- **Dependencies.** Prefer what the platform, the stack or an installed package already does. A new package needs a reason; pin it to an exact version at least two weeks old (`bun add --exact`).
- **UI.** Change `DESIGN.md` first, then code; no colour, size, radius, shadow or duration outside it (tokens via `map/tokens.ts`). Components are React and render on the server; shadcn components live in `src/web/ui` (Base UI variant, copied from the registry with the source in the header). No DOM from strings: the only raw markup is `src/web/ui/rawBlock.tsx` for fixed server blocks.
- **State.** Shareable state (filters, grouping, selection) lives in the URL through the nuqs descriptor `src/web/map/model/url.ts`; session state in the reducer `src/web/map/model/state.ts`; component-local state stays in the component. Never in the DOM, never by writing history directly.
- **Pure first.** Logic that does not need the DOM or the database goes in a pure module with unit tests (`web/map/model`, `catalog`).
- **Types.** `strict` plus `noUncheckedIndexedAccess`. Narrow with a real check where a value can be missing; use `!` only where an invariant guarantees it, with a short comment naming the invariant when it is not obvious.
- **React effects.** Declare every dependency (Biome enforces it). A callback read inside an effect goes through `useEffectEvent`. A `biome-ignore` needs the reason on the same comment.
- **Bugs.** Reproduce first: a failing unit test, or an e2e spec for anything interactive, then the fix. Do not weaken or delete a test to make it pass.
- **Budget.** `/map` first load and on-demand chunks have byte limits in `DESIGN.md`, checked by `test/mapBundle.test.ts`. Measure before adding a dependency to the public bundle.
- **Done means.** `bun run check` and `bun run e2e` pass, and for UI work you have looked at the result in a browser at 1280×800 and 390×844, light and dark.
- **Writing.** Comments, commits and docs: plain sentences, no em dashes. Commit messages say what changed and why.

## Schema changes

Each module's `migrate` is the base: idempotent DDL that runs on every start (`CREATE TABLE/INDEX IF NOT EXISTS`, `hasColumn` before an `ALTER TABLE ... ADD COLUMN`, `replaceIfChanged` for views and triggers). Anything that must run once goes in `STEPS` in `src/migrate.ts`: a rename, a type change, a table rewrite, a backfill or a data fix.

The baseline of 2026-12-10 replaced the earlier history (there was no production data to keep; `docs/technical/schema-target.md`). `STEPS` started empty again, and the base DDL is the target schema for catalog, ingestion, curation and web.

- A fresh file is stamped with `PRAGMA application_id` (`BASELINE_APPLICATION_ID`). A file that has tables but not that id was made by the schema before the baseline, and `migrate` refuses it with a message to start from a fresh file. Moving such a database is a separate, operator-approved step: events re-sync and members sign in again.
- Add a step by appending a function to `STEPS` with a comment naming its number and why. `PRAGMA user_version` counts the steps that have run, and the runner writes it in the same transaction as the steps.
- Never edit, reorder or remove a step that has shipped. Fix a bad step with a new one.
- A step runs on a fresh database too, right after the base has made empty tables, so it must be correct there.
- A database whose version is above `STEPS.length` was migrated by a newer build, and `migrate` refuses it.
- Tables are `STRICT`. A rule a CHECK can express is a CHECK, not a trigger. Names follow the conventions in `schema-target.md`: `state` for a lifecycle and `kind` for a discriminator, `src_` for a source's claim, `is_*` for a 0 or 1 flag, `*_at` for an instant.
- Test a step from version 0 with old data, as `test/migrate.test.ts` does.

## Parked: go-together

Go-together (ticket upload, group matching, group thread, meet card, after-show feedback) was built, tested end to end, then taken out of the running product for the guide-first launch (decision P4 in `docs/product/decisions.md`; product record `docs/product/go-together.md`). It was split by whether the code touches the database:

- **Parked in the tree, tested, not wired.** In `src/social/model/`: `eligibility.ts`, `feedback.ts`, `groupLoss.ts`, `grouping.ts`, `matchable.ts`, `planState.ts`, `schedule.ts` and `threadWindow.ts` (`index.ts` still re-exports them; nothing live imports it). In `packages/contract`: `ticket.ts`, `app/plans.ts`, `app/groups.ts`, `app/thread.ts`, `app/feedback.ts` and `app/reports.ts`. In `apps/mobile/src`, the pure models and prop-driven components, which keep their unit tests and Storybook stories but have no route. Each parked file starts with a `// Parked: go-together` line, and `parked-go-together-is-not-wired` in `.dependency-cruiser.json` fails a live `src/` import of a parked server or contract file. Not parked, because live code uses them: `src/social/model/tunables.ts` (rate limits, sessions, the ticker), `src/social/model/phone.ts`, and `packages/contract/profile.ts` (`PATCH /me/profile`, the `/me` shape).
- **Deleted, kept on the git tag `archive/go-together`.** In `src/social`: `plans.ts`, `tickets.ts`, `groups.ts`, `matching.ts`, `shows.ts`, `thread.ts`, `feedback.ts`, `neverPairs.ts`, `handles.ts` (handle review) and `reports.ts` (reports were filed about a group member, so they went with groups). The tables `social_handle`, `start_override`, `plan`, `ticket_proof`, `show_group`, `group_member`, `message`, `thread_presence`, `downvote`, `met_edge`, `feedback_close` and `report`, the `eligible_show` view and their indexes; a database made before step 0 still holds them until the baseline step drops them. In `src/app-api`: the routes `plans.ts`, `groups.ts`, `thread.ts`, `feedback.ts`, `reports.ts` and `shows.ts` (`GET /shows/:publicId`), `PUT /me/handle`, `ticketFile.ts`, and the ticker passes for transitions, feedback, ticket files and queue alerts. In `src/admin`: the pages and API for tickets, handles, shows (start times and cafes), reports and the funnel, and the signed file links they used. `src/web/groupEligible.ts`, the "Go with a group" link and `/e/:id/go` page on the site; the `group_eligible` filter on `/api/events` is accepted and ignored, and every event answers `group_eligible: false`. `e2e/goWithGroup.spec.ts`, `bench/hot-show.ts`, `scripts/load-smoke.ts`, the go-together operator routes in `e2e/mobile-operator.ts` and the go-together members, groups and cafe in `scripts/seed-staging.ts`. `GET /me` still carries `handle` and `matchable` because the contract needs them, with the neutral values "missing" and "not matchable". The app screens and routes and the Maestro flows go in the mobile half of step 0. The tests for all of these went too.

In `apps/mobile` exactly:

- Parked: `src/model/` `groupFacts`, `meetCard`, `meetWindow`, `thread`, `planStatus`, `planSteps`, `goPlan`, `plan`, `walk`, `ticketFile`, `report`, `handle`, `deletion` (each with its test) and `planFixtures`; `src/screens/meet/` (`MeetView`, `MeetMap`, `SafetySheet`, `StaticMap`, `fixtures`, with stories and tests); `src/screens/thread/ThreadView` (with stories); `src/screens/plan/PlanSteps`; `src/ui/` `StatusStep`, `ProfileCheckStrip` and `EmergencyCall`; `src/copy/` `meet`, `thread`, `plan`, `after` and `profileCheck`.
- Deleted: the Plans tab and the routes `plans/[planId]` (index, ticket, cancel), `groups/[groupId]` (meet, thread, after), `show/[publicId]/go`, `report` and `settings/` `social`, `blocked`, `safety` and `how-matching-works`; the screens `after`, `go`, `plans`, `report`, `ticket`, `MeetScreen`, `ThreadScreen`, `PlanScreen`, `CancelScreen`, `PlanView`, `CancelView`, `RevealCount`, the home plan bar, the show's Looking line and Go button, and the settings pages above; `src/api/` `plans`, `groups`, `thread`, `feedback`, `blocked`, `reports`, `features`, `location`, `locationNative`, `mutations` and `retry` (offline mutation replay); `src/content/`; `useMeetLocation`; the copy files `go`, `plans`, `ticket` and `report`; the profile's handle field, women-only switch and handle check strip on Home; the Maestro flows `after-show`, `cancel`, `funnel`, `group-shrinks`, `loop-group`, `loop-join`, `loop-meet`, `loop-no-group`, `profile-check`, `report`, `thread` and `ticket-rejected`, the subflows `start-plan` and `operator`, the scripts `operator.js`, `clock.js`, `expect-posthog-events.js` and `posthog-reset.js`, and the visual stories and baselines of the deleted screens. Every push tap opens Home, and an old `/show/<id>/go` link opens the show.

Rules while it is parked:

- Do not import parked code from a route, a ticker pass or a screen. Do not delete it either: a refactor that breaks a parked file fixes it, the same as live code.
- Do not add flags or stubs for go-together. It comes back as a rebuild.

To bring it back:

1. Read `docs/product/go-together.md` (how it returns: one partner event first) and the go-together section of `docs/technical/schema-target.md` (the new tables: `plan`, `ticket_proof`, `event_group`, `group_membership`, `message`, `downvote`, `met_edge`).
2. `git diff archive/go-together main --stat` lists everything that was removed. `git show archive/go-together:<path>` reads a file; `git checkout archive/go-together -- <path>` restores one as a starting point.
3. Port the deleted tests first (`test/appPlans`, `appGroups`, `appThread`, `appTickets`, `socialGroups`, `socialPlans`, `socialTick`, `feedback`, `e2e/goWithGroup.spec.ts`), rewritten against the new tables. They record the behaviour we settled on, including the edge cases from reviews.
4. Write the DB layer and routes against the new tables, calling the parked rules. Wire the parked app components into new routes. Remove the `// Parked` lines from what is live again.

## Workspaces

The root is still the server package. `apps/*` and `packages/*` are Bun workspaces (`workspaces` in `package.json`).

- `packages/contract` (`@turnout/contract`): Zod schemas and pure rules shared by the server and the app. Exists.
- `packages/design-tokens` (`@turnout/design-tokens`): data generated from `DESIGN.md`. Coming with the token pipeline.
- `apps/mobile`: the Expo app (SDK 58, Expo Router, Uniwind, React Compiler). Its own TypeScript project, ESLint and Jest; its stack is in `docs/technical/plans/mobile-stack.md`, its accounts and CI in `docs/technical/plans/mobile-accounts.md` and `mobile-ci-budget.md`.

### The mobile app

To try the app on a phone or simulator, run `bun run mobile:dev` from the root: the seeded staging server, Metro for the development build, the test numbers and each sign-in code (`docs/technical/mobile/try-the-app.md`; there is no Expo Go, the development build comes from the `mobile-dev-build` workflow or `apps/mobile/ci/build-dev-android.sh`). Run from `apps/mobile`: `bun run start` (needs a development build), `bun run storybook` (the same with Storybook on), `bun run typecheck`, `bun run lint`, `bun run test`, `bun run doctor`, `bun run export` (Metro bundles both platforms; the quickest check that the app builds). `ios/` and `android/` are git-ignored: the native projects are generated by `expo prebuild` (CNG) and never edited by hand. A native change goes through a config plugin in `app.config.ts`.

- **Variants.** One `app.config.ts`, four variants chosen by `APP_VARIANT` (`development`, `e2e`, `preview`, `production`), each with its own bundle id and URL scheme so they install side by side. The rules are pure functions in `config/variants.ts` with tests. `EXPO_PUBLIC_API_URL` is required for `preview` and `production`; `e2e` points at the seeded server (`10.0.2.2` on Android, `localhost` on iOS). The Google Maps key comes from `GOOGLE_MAPS_ANDROID_API_KEY` (an EAS variable or the git-ignored `apps/mobile/.env.local`) and the config throws when it is missing for `preview` or `production`. A key never goes in a tracked file, and gitleaks scans for one.
- **Layout.** `src/app` is routes only (entry points) and each route file starts with `// Board: B<step>.<n>`. `src/ui` is the design system and app components, `src/ui/primitives` the vendored reusables, `src/ui/moments.ts` the haptic moments. `src/model` is pure logic with no React Native import. `src/api` is the client and the query cache, `src/copy` every user-facing string, `src/analytics` the typed events and Sentry, `src/screens/<screen>` the views per screen. Tests sit next to the code, but never under `src/app`, because Expo Router bundles every file there as a route (the router test is `src/router.test.tsx`).
- **Styling.** Uniwind with Tailwind 4: `className` on React Native components, tokens from `src/theme.css` (generated from `DESIGN.md` through `@turnout/design-tokens`). Class names must appear as whole literals so Tailwind can find them (a lookup table, not a template string). Dark mode follows the system; there is no in-app toggle. Jest has no Uniwind runtime, so a component test asserts the `className` prop, not pixels; pixels are the Storybook and visual-diff job.
- **No color literals.** `lint/no-color-literals.grit` fails Biome on a hex, `rgb()`, `hsl()` or `oklch()` string in `apps/mobile/src`. Use a token class (`bg-primary`) or `useColors()` from `src/ui/theme.ts`. A color is added to `DESIGN.md` first.
- **Haptics.** `expo-haptics` is imported only in `src/ui/moments.ts` (`haptics-only-in-moments`).
- **Copy.** Strings live in `src/copy`. `src/copy/copy.test.ts` fails on the banned words ("verified", "ID check", "KYC") and on guilt copy. A string that makes a safety claim is worded as what we do (we check a handle), never as an identity check.
- **Environment.** Read `process.env.EXPO_PUBLIC_*` by its full name only (`expo/no-dynamic-env-var`): Metro inlines it at build time, so `process.env[name]` is empty in a build.
- **React Compiler.** On for the app. ESLint (`apps/mobile/eslint.config.mjs`) runs the compiler rules and `expo/no-dynamic-env-var` only; formatting and everything else is Biome. Do not add `useMemo` or `useCallback` for speed; write plain components.
- **Storybook.** React Native Storybook 10 runs in the `development` and `e2e` variants only: the route `src/app/storybook.tsx` is gated by `EXPO_PUBLIC_STORYBOOK === "1"`, which is inlined, so a release bundle drops it (checked once at F16, 7.7 MB to 4.2 MB). `turnout-e2e://storybook?story=<id>` opens a story; the id is the lower-cased title and name joined by `--` (`screens-home--loaded`). `.rnstorybook/storybook.requires.ts` is generated by Metro and committed; do not edit it.
- **Flows.** `apps/mobile/.maestro` holds the Maestro flows and the visual capture (`.maestro/README.md`); the CI scripts that build and run them are `apps/mobile/ci` and `apps/mobile/.maestro/ci`. Visual baselines are Git LFS files (`docs/technical/plans/mobile-visual-testing.md`); never commit a baseline from a developer machine.
- **EAS.** `apps/mobile/eas.json` has the profiles; `.easignore` is at the repo root (a monorepo's git root). No `eas build` runs from CI on a pull request, and only `eas-update.yml` and `eas-build.yml` use `EXPO_TOKEN`.

### The contract

- Zod only (pinned 4.6.6 in the package). No `bun:` or `node:` import, no import from `src/`, no runtime API. The package compiles with `types: []` and `lib: ["ES2022"]`, so a Bun, Node or DOM global is a type error.
- Files: `category.ts` (the vocabulary and classifier; `src/catalog/category.ts` re-exports it, import from `@turnout/contract/category` so the browser bundle never pulls in zod), `events.ts`, `profile.ts` (gender, group preference and the women-only rule, handle normalization), `ticket.ts` (proof kinds and file rules), `app/*.ts` per API area. Import a subpath, not the index, from code that ships to a browser.
- Every request schema is `.strict()`. Response schemas are not, so the server can add a field.
- Each enum and rule lives here once and both sides use it. The server vocabulary wins over any app name.
- A rule that both sides must apply (women-only, `normalizeHandle`, the ticket file check) goes here with a test in `test/contract.test.ts`.

## Module map

- `src/cli.ts`: composition root. Opens the DB, calls `migrate`, dispatches sync, serve, mute, geocode, admin.
- `src/migrate.ts`: WAL pragma, the old-schema refusal, then each module's `migrate` in order (`catalog` first, `social` last: its foreign keys point at `event` and `venue`), then the numbered one-off steps in `STEPS`, all in one transaction (see "Schema changes").
- `src/social/`: the people tables and the DB layer over them (members, sessions, OTP challenges, profile, consent, rate buckets, devices, notices, reels). `schema.ts` owns the tables. `model/` is pure: `tunables.ts` (every number the rules and rate limits use) and `phone.ts` are live; the rest of `model/` is parked go-together (see above). No I/O in `model/`, and time comes in as an argument. Beside the DB files sit `operator.ts` (every operator write), `tick.ts` (the ticker's lease and step bookkeeping), `bans.ts` (the ban list: `BAN_PEPPER` hashes, never a user id), `deletion.ts` (`eraseMember`, the one erase path for self, request and ban; `request` is the operator erasing on the member's written request, with no ban row) and `adminReads.ts` (read-only views for the admin). `social` imports no `web`, `admin`, `app-api`, `ingestion` or `curation`.
- `src/app-api/`: the HTTP layer for the app, mounted at `/api/app/` by `cli.ts`. `index.ts` builds the `AppContext` (writable db, clock, env-derived config, senders, stores) and `appResponse`; `routes/` holds one file per area (auth, me, notices, devices, reels, files and the rest); `ticker.ts` runs the 30 s tick with a lease (pushes, receipts, housekeeping); `vendors/` holds the WhatsApp and push senders behind interfaces with fakes. Only `cli.ts` imports it.
- `src/utils/`: FetchLike, USER_AGENT, sleep, IST time helpers, sqlite helpers, `openDb.ts` (the one place a SQLite file is opened: WAL, `busy_timeout`, `foreign_keys`), `clock.ts` (`Clock`, `fixedClock`, `adjustableClock`: time is injected, never read inline), and the cross-surface design helpers: `theme.ts` (the one theme preference protocol, used by `web` and by `admin/ui`; the admin's pre-paint script is `bootScript("class")` injected into its shell by `admin/themeBoot.ts`, not a copy), `design.ts` (reads DESIGN.md's front matter), `brandMark.ts` (the logo mark, colors from DESIGN.md).
- `src/catalog/`: what an event and a venue are. Types, area (with area centres), category, `city.ts` (the one city we run, seeded into `city`), venue (coordinate rules), dedupe (groups listings; `ListingRow`), `listability.ts` (what makes a listing live), and the city, venue and event tables. An event is the one row plans, groups, reels and pages point at; its fields come from its primary listing.
- `src/ingestion/`: sync run, source health, the `source`, `listing` and run tables, `sources/` (one file per source plus registry), and `geocode/` (the `Geocoder` interface, one file per provider, `runGeocode.ts`). Sync stores one listing per occurrence a source printed (`src_*` columns), then resolves: dedupe links each live listing to an event and picks the primary. `putEvent.ts` writes an event and its primary listing directly, for fixtures, the staging seed and the load scripts.
- `src/ingestion/agent/`: the `agent:grok` source. Opt-in, never delist on absence. A coding-agent CLI writes `events.jsonl` in `agent-runs/<syncRunId>-<harness>/` next to the `--db` file (the admin reads the same place); `verify.ts` re-fetches each record's page; `report.json` lists what was quarantined or rejected.
- `src/curation/`: mute rules and their table.
- `src/admin/`: internal console for running and debugging the pipeline. `api.ts` and `reasons.ts` are plain functions over the DB, `runs.ts` spawns syncs as child processes, `server.ts` routes and guards, `start.ts` serves the React and shadcn/ui frontend in `ui/` through Bun HTML imports. `files.ts` opens the object store the app uses, so an erase deletes the member's photo. It also holds the account page (find by member id or phone, suspend, reinstate, erase on request, ban), the ban-list lift, the failed-notice list and the reels (`ui/pages/accounts.tsx`, `bans.tsx`, `notices.tsx`, `reels.tsx`). Ban, lift and reinstate need `BAN_PEPPER` (the app's value) on the admin process and answer 503 without it; erase on request does not. Only `cli.ts` imports it.
- `src/web/ui/`: `map.tsx` (mapcn's Map and markers, adapted, header names the source) and shadcn/ui Base UI components (`components.json`, `style: base-nova`; the admin keeps `radix-nova` in the root `components.json`), the public Tailwind entry `styles.css` (it maps the shadcn variables from `map/tokens.ts` and holds no values), and `lib/utils.ts`. `fonts.ts` in `web/` serves Inter.
- `src/web/site/`: the listing, category, area, venue and event pages as React components rendered to a string on the server (`Document.tsx` is the page shell, `Listing.tsx`, `Detail.tsx`, `Header.tsx`). They read the same DESIGN.md tokens as the map, the chrome in `web/ui/chrome.ts` and Inter. The only script is the theme toggle's (`web/theme.ts`); there is no client bundle. `web/pages.tsx` keeps the route handlers, the programmatic-route matcher and the JSON-LD; `web/viewLinks.ts` writes the List and Map links that carry category, area and free across.
- `src/web/map/model/`: pure map state shared by server and browser. `selection.ts` resolves the URL's raw `venue` and `event` once, in `MapApp` against what is shown (`none | venue | event`, a known venue with an unknown event keeps the venue), and defines `MapState`, the filters plus that Selection. `MapFilters` has no venue or event: components carry the Selection, links are built from a `MapState`, and `url.ts` writes it back as the URL's pair. `EventRow` takes a `RowContext` (`type | day | venue`).
- `src/web/`: everything the public sees. Routes, queries, HTML pages, JSON API, feeds, the `event_summary` view (an event with its primary listing's source, slug and labels) and the `listable_event` view. `web/map/` holds `/map` and `/api/map`: `model/` is pure logic shared by server and browser (`filters.ts`, `url.ts` the nuqs descriptor for the URL, `group.ts`, `selection.ts`, `state.ts` the session reducer, `format.ts`), `components/` is the React tree (`MapSlot` loads `MapCanvas` on demand; `MobileSheet` is the phone Drawer, its own chunk; `MapApp` reads the URL through nuqs, owns the session and issues camera commands derived from filter changes; `MapHeader` is the top row (brand, search, List / Map switch, theme) and `MapControls` the zoom, locate and compass column; the Filters popover and the distance slider are lazy chunks; `MapCanvas` holds MapLibre and renders markers as portals), `css/` is the map stylesheet, one file per surface (base, filters, panel, layout, markers, phone, sheet) written only with the generated DESIGN.md tokens, and `src/web/ui/rawBlock.tsx` is the only place a string becomes markup (fixed script and style blocks); `server.tsx` renders it to HTML for GET /map with the boot snapshot as JSON, `client.tsx` hydrates it, `basemap.ts` is the OpenFreeMap style, bundled on server start by `assets.ts` (production React) and loaded by `/map` only. There is no `innerHTML` in `web/map`; `test/mapSource.test.ts` fails if one appears.

## Dependency rule

Enforced by dependency-cruiser (`.dependency-cruiser.json`, `bun run deps`).

- `utils` imports nothing from the other modules.
- `catalog` imports `utils` only.
- `curation` imports `utils` and `catalog`.
- `ingestion` imports `catalog` and `utils`, never `web` or `curation`.
- `web` imports `catalog`, `curation` and `utils`, never `ingestion`.
- A file in `ingestion/sources/` imports `shared.ts` and `types.ts`, never another source.
- No cycles. Only `cli.ts` and `migrate.ts` may import across modules freely, and nothing imports them.
- `admin` imports `catalog`, `curation`, `utils` and, from `ingestion`, only `sources/registry.ts` and `schema.ts`. Never `web`. Nothing but `cli.ts` imports it. `admin/ui` imports `utils` and the types in `admin/api.ts` only. `admin` may import `src/social/*` (the read views and `operator.ts`) but never `app-api`.
- `web/ui` imports `utils` and itself only, so it stays a leaf any page can use.
- `packages/contract` imports itself and `zod` only (`contract-is-pure`). `packages/design-tokens` imports nothing outside itself (`design-tokens-is-data`). Nothing in `src/` imports `apps/` or `packages/design-tokens` (`src-not-to-apps`).
- `src/social/model` imports no `bun:`, `node:` or core module and nothing from the DB files of `src/social` (`social-model-pure`, `social-model-no-io`, `social-model-no-bun`). `src/social` imports no `web`, `admin`, `app-api`, `ingestion` or `curation` (`social-layer`). `src/app-api` imports no `web` or `admin` (`app-api-layer`) and only `cli.ts` imports `src/app-api` (`only-cli-imports-app-api`). `src/web` imports nothing from `src/social` (`web-never-imports-social`). No live file in `src/` imports a parked go-together file (`parked-go-together-is-not-wired`). `catalog`, `curation`, `ingestion` and `utils` never import `social` or `app-api`. `test/dependencyRules.test.ts` proves the rules fail on a bad import.
- Mobile rules, matched on `apps/mobile/src`: `app-not-to-server` (nothing in the app imports `src/`), `ui-is-a-leaf` (`src/ui` never imports `src/app`, `src/api` or `src/screens`), `model-is-pure` (`src/model` imports no React Native or Expo module), `routes-are-entry` (nothing imports from `src/app`), `haptics-only-in-moments` and `no-circular`.
- `bun run deps` cruises `src` and `packages`, then `apps/mobile/src` and `apps/mobile/config` with the app's own tsconfig (an absolute `--ts-config` path; a relative one fails with TS18003).
- `test/`, `e2e/` and `bench/` are exempt.

Lint rules that guard architecture: `lint/no-html-strings.grit` (no string-built DOM in `src/web`), `lint/no-history-writes.grit` (nuqs owns the URL in `src/web/map`), `lint/no-color-literals.grit` (no color strings in `apps/mobile/src`), and `noDangerouslySetInnerHtml` everywhere but `rawBlock.tsx`. Biome plugin `includes` need a `**/` prefix (they match absolute paths).

## Invariants

- An unhealthy or failed source never delists its listings (`ingestion/sync.ts`, `ingestion/health.ts`). An event is delisted only when no live listing remains: active, from an enabled source (`catalog/listability.ts`, `test/listing.test.ts`).
- A source whose terms are `restricted` is disabled, and a `CHECK` keeps it so. BookMyShow is restricted; its parser and fixture test stay. A disabled source is never fetched and its listings do not count as live.
- An event has at most one primary listing (partial unique index on `listing(event_id) WHERE is_primary = 1`).
- Category and area are decided once at ingest and never re-parsed when serving (`ingestion/sync.ts`, `catalog/category.ts`, `catalog/area.ts`).
- Every public surface reads `listable_event`, never `event` or `listing` directly (`web/schema.ts`). It keeps an event that is active, has a venue, has a live listing and is not muted.
- Agent output is published only after `ingestion/agent/verify.ts` finds every evidence quote on a page we fetched.
- The venue owns coordinates; nothing outside the Hyderabad box or on the city-centre placeholder is ever shown as exact (`catalog/venue.ts` `isUsablePoint`, `placeVenue`; the map, "near me" and distance sorting read `venue.lat/lng`, never a listing's `src_lat/src_lng`). Automation never overwrites a `manual` venue.
- The admin's write handle touches `mute_rule`, and, from M3, the social tables only through `src/social/operator.ts`, which writes an `operator_action` row for every change (amended 2026-10-26). Syncs it starts run in a child process (`admin/runs.ts`).
- `admin/reasons.ts` explains why an event is not in `listable_event`; `test/adminReasons.test.ts` fails if the view and the reasons disagree.
- `NOT_MUTED`, `countMuted` and the admin's mute reasons all use `RULE_MATCHES_EVENT` (`curation/mute.ts`).
- Every SQLite file is opened with `openDb` (`utils/openDb.ts`), so each handle has WAL, `busy_timeout = 5000` and `foreign_keys = ON`. Do not call `new Database` in `src` or `e2e`.
- Product code takes a `Clock` and never calls `new Date()` for "now". The ticker, the rate limits and the staging `__test/clock` route depend on it.
- A new source is one file in `ingestion/sources/` plus one line in `registry.ts` plus a fixture test, plus a row in `SEEDED_SOURCES` (`ingestion/schema.ts`) that decides its terms.
- No member route answers with another member's id, phone, name or photo (`test/appAudit.test.ts`). The T-3h rule for co-member data is parked with go-together.
- One 404 `not_found` for a thing that does not exist, is not yours, or is not yet visible. The three cases are never told apart (`app-api/errors.ts` `notFound`).
- A refresh token traded in is reuse and signs the member out everywhere, except for a retry inside `tunables.session.refreshGraceSeconds` (30 s) while its replacement is still unused (`app-api/sessions.ts`). The app must single-flight refresh (A1): one refresh in flight at a time, every caller waiting on it, and the new pair stored before the next call is made.
- No location is stored on the server (`test/location.test.ts`).
- No handle appears in any response to another member. Only the operator sees it (`packages/contract`, `test/contract.test.ts`).
- No secrets or personal data in the repo: no real phone, email, name or token in code, tests, docs or fixtures. `scripts/pii-scan.ts` and `test/noRealPhones.test.ts` enforce it; tests build a valid Indian number at run time (`test/appHelpers.ts` `indianMobile`).
- Every app route validates its body and query with a `.strict()` Zod schema from `@turnout/contract`; an unknown key is a 400 (`test/contract.test.ts`).
