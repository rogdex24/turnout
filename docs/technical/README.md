# Technical

How Turnout is built and run. The contributor contract is [`AGENTS.md`](../../AGENTS.md) at the repository root; design tokens and UI rules are in [`DESIGN.md`](../../DESIGN.md).

## The shape in one paragraph

One Bun and TypeScript process serves the public site, the map, the JSON API, the calendar feeds and the mobile app's API from one SQLite file. A 30 s ticker runs the background passes under a lease. Syncs run in a child process four times a day. The admin console is a separate process on loopback. The Expo app lives in `apps/mobile`; the Zod schemas the server and app share are in `packages/contract`. It runs on one VM, with Litestream backing the database up to object storage.

## Plans: where it is going

- [`schema-target.md`](schema-target.md): the agreed next schema. It covers events and listings, hosts, series, tags, saves, follows, reviews, attribution, pricing and entitlements, and go-together when it returns.
- [`ui-experience.md`](ui-experience.md): the motion, haptics and personal prompts plan.
- [`plans/mobile-next.md`](plans/mobile-next.md): what the mobile app needs next.
- [`plans/mobile-finding-events.md`](plans/mobile-finding-events.md): how the filters, prompts and photos on Home work, and the evidence behind them.
- [`plans/mobile-interactions.md`](plans/mobile-interactions.md): how touch and motion work in the app, what is built and what waits. [`plans/mobile-premium-moments.md`](plans/mobile-premium-moments.md) holds the larger moments, mostly for go-together.
- [`plans/product-tracking.md`](plans/product-tracking.md): counting, search, location and PostHog. Built; it says what is left and what to set at deploy.

## Discussions: how we decided

- [`discussions/2026-12-10-schema-review.md`](discussions/2026-12-10-schema-review.md): three independent schema reviews and what we took from each.
- [`discussions/2026-12-10-scale-and-hosting.md`](discussions/2026-12-10-scale-and-hosting.md): how far SQLite on one VM goes, Cloudflare, and the scaling ladder.
- [`decisions.md`](decisions.md): the running log of technical decisions.

## How it works today

- [`data-model.md`](data-model.md), [`data-map.md`](data-map.md): the current schema and what each column holds.
- [`map.md`](map.md), [`map-states.md`](map-states.md), [`map-design-pass.md`](map-design-pass.md): the `/map` surface.
- [`admin-panel.md`](admin-panel.md): the internal console.
- [`agent-harness.md`](agent-harness.md): the AI-agent ingestion source.
- [`research/`](research/): one research note per event source.

## Running it

- [`deploy.md`](deploy.md), [`runbook.md`](runbook.md), [`release-gate.md`](release-gate.md).
- [`google-setup.md`](google-setup.md), [`meta-setup.md`](meta-setup.md): Maps, push and WhatsApp accounts.
- [`mobile/`](mobile/): trying the app on a phone, WhatsApp autofill.
- [`plans/`](plans/): the mobile stack, accounts, CI budget, Play release, visual testing, and the map migration.

## Reviews and security

- [`review/`](review/): codebase, UI and verification reviews by date.
- [`security/`](security/): MASVS reviews of the app and the server.
- [`public-repo-checklist.md`](public-repo-checklist.md).
