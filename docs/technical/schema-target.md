# Target schema

Status: the agreed design for the next schema, written 2026-12-10. It is not built yet. The schema in code today is described in [`data-model.md`](data-model.md) and [`data-map.md`](data-map.md); this file is where it is going. Product context: [`../product/guide.md`](../product/guide.md) (built now) and [`../product/go-together.md`](../product/go-together.md) (paused, removed from `main`, rebuilt later).

How we got here: three independent reviews of the current schema (Claude, Codex gpt-6.2-astra, and Fable 5.2 designing from the spec alone) and the product decision [P4](../product/decisions.md). Summary in [`discussions/2026-12-10-schema-review.md`](discussions/2026-12-10-schema-review.md).

There is no production data yet, so this is a fresh baseline, not a migration.

## Principles

1. **Find identities before columns.** What a source published (a listing) and the real occurrence people go to (an event) are two things. Members, reviews, reels and plans point only at the event.
2. **Every column is a fact, a decision or an act.** A source's claim gets the `src_` prefix. Our decision is a plain column. Something we did is a `*_at` stamp. A member's agreed copy gets `snap_`.
3. **One fact in one place.** A copy is allowed only as a deliberate snapshot, or when a constraint makes it impossible to disagree (a composite foreign key).
4. **The database refuses illegal states.** Use `STRICT`, `NOT NULL`, `CHECK`, foreign keys, and partial unique indexes for "at most one live X". Rules that need counts or time (group size, gender caps, the join window) live in pure code and are listed as such.
5. **One value per row is a column; many is a table.** Presence and check-in are columns on a membership; reviews are rows.
6. **Every background job is "rows in state A due before T".** Each job has an index and an idempotent filter.
7. **Design deletion on day one.** Personal data lives in rows that erasure deletes. History points at a tombstone that survives.
8. **Stay portable.** No SQLite-only tricks in hot paths, so a later move to Postgres is a driver change.

## Conventions

- Tables are singular snake_case: `event`, `listing`, `group_membership`. Never `show`.
- Keys are ULID text in `id`. A reference is `<table>_id`, with a role prefix when a row has two (`voter_member_id`).
- `*_at` is a UTC instant as fixed-width ISO-8601 text. `*_date` is an IST calendar date. `is_*` is an integer 0 or 1 with a CHECK.
- `state` is a lifecycle and `kind` is a discriminator, never `status` or `type`.
- `src_` marks a source's unverified claim, `snap_` a member's agreed copy, `*_hash` a one-way hash, `*_key` an object-store key.
- Every table is `STRICT`. `WITHOUT ROWID` is used only for small composite-key tables.

## Domains

### Catalog: what is on

| Table | Key columns | Notes |
|---|---|---|
| `source` | `id`, `key` UNIQUE, `kind` (api, scrape, host_submitted, manual), `terms_state` (allowed, partner, restricted), `is_enabled` | A restricted source cannot be enabled (CHECK). |
| `sync_run`, `sync_run_source` | run, source, `outcome` (ok, failed, skipped), counts | A failed run never counts toward delisting. |
| `listing` | `source_id`, `src_event_id`, `src_slot_id` (UNIQUE together), `event_id`, `is_primary`, `state`, `src_title`, `src_starts_at`, `src_lat`, `src_lng`, `src_categories` (JSON), `last_seen_run_id` | What one source said. `event_id` is the dedupe decision. A partial unique index allows one primary listing per event. |
| `post`, `post_event` | `url` UNIQUE, `host`, `caption`, `posted_at`, `state` (waiting, approved, rejected), `decided_at`; `post_id`, `event_id` UNIQUE | A host's post that waits for a person. `decided_at` is set exactly when the post is not waiting (CHECK). What we read out of the caption is never stored. An event comes from one post at most. |
| `post_sent` | `post_id` primary key, `code` UNIQUE, `find_us`, `comes_alone` | What a host added when they sent a post from the website. Deleted with its post after 60 days when nothing came of it. |
| `instagram_account` | `name` primary key (lower case, CHECK), `added_at`, `last_read_at`, `last_failure` | The hosts' accounts we read. Removing one deletes the row and leaves its posts. |
| `ad_host` | `page_id` primary key, `name`, `instagram` (lower case, CHECK), `ad_url`, `words`, `found_at`, `rejected_at` | The advertisers whose ads name Hyderabad. `rejected_at` keeps the row of one that is not for us, so its ads stay out. |
| `ad_search` | `query` primary key, `last_worked_at`, `last_failure` | The searches of Meta's Ad Library. |
| `raw_payload` | `listing_id`, `body`, `fetched_at` | Cold, for debugging only. |
| `city` | `slug` UNIQUE (`hyderabad`), `name`, `timezone`, bounding box, centre | One row per city we run. Seeded with Hyderabad. |
| `venue` | `name`, `city_id`, `name_key` UNIQUE per city, `area`, `address`, `lat`, `lng`, `geocode_state`, `geocode_source` | Owns coordinates and the city. Areas belong to a city. CHECKs replace today's triggers. A manual venue is never overwritten. |
| `organiser` | `name`, `slug` UNIQUE, `instagram`, `website`, `is_partner`, `newcomer_note`, `skill_level`, `what_to_bring`, `typical_size`, `languages`, `food`, `alcohol`, `taking_part`, `find_us`, `find_us_checked_at`, `find_us_venue_id` | The host. The newcomer fields are the product's differentiator. |
| `organiser_contact` | `organiser_id`, `contact_name`, `phone`, `email` | Private. Never in a public response. Erasable on its own. |
| `series` | `organiser_id`, `title`, `rule_text` ("every Saturday 4 pm"), `default_venue_id`, `state` | A recurring event. Its dates are `event` rows. |
| `event` | `title`, `description`, `starts_at`, `time_kind`, `ends_at`, `venue_id`, `organiser_id`, `series_id`, `category`, `area`, `price_min`, `is_free`, `tickets`, `booking_url`, `image_key`, `origin` (source, organiser, operator, member), `state` (pending_review, active, delisted, cancelled), `newcomer_note` and `find_us` (each overrides the organiser's), `operator_starts_at` | The one row everything points at. `category` and `area` are decided at ingest. |
| `tag`, `event_tag` | `tag(facet, slug, label)`, with `facet` in (activity, audience, skill, language, setting, access); `event_tag(event_id, tag_id)` | Open-ended metadata without a new column per idea. Index `event_tag(tag_id, event_id)`. |
| `edition`, `edition_item` (built 2026-12-28) | `edition(slug UNIQUE, kind weekly or collection, title, intro, first_day, last_day, state draft or published, published_at)`; `edition_item(edition_id, event_id, position, line)`, the first two the PK | The weekly picks, and the same shape for a festival. Read through `listable_event`. |
| `city_place` (built 2026-12-28) | `slug` UNIQUE, `name`, `kind`, `area`, `lat`, `lng`, `point_source`, `line`, `alone`, `heads_up`, `official_url`, `wikidata_id`, `checked_at`, the photo's key, size and credit, `state` draft or published, `edited_at` | Somewhere to go on any day. No event and no venue points at it. |
| `mute_rule` | `field`, `value` | As today. |
| `reel` | `shortcode` UNIQUE, `event_id` or `organiser_id` (exactly one, CHECK), `unpublished_at` | A host's reel outlives a date. |

The public boundary stays a view, `listable_event`: active, has a venue, not muted, from an enabled source. Revisit a stored `is_listable` column only if the listing page measures slow.

Hot indexes:

- `event(starts_at, id) WHERE state = 'active'`, plus the same with a `category`, `area`, `organiser_id` or `series_id` prefix where a page filters on it.
- `listing(event_id)`.
- `venue(id)`. "Near me" reads venue points, never `src_lat`.

### Members and their activity

| Table | Key columns | Notes |
|---|---|---|
| `member` | `state` (active, suspended, stopped, banned, deleted), `created_at`, `deleted_at` | The tombstone. Nothing personal. |
| `member_private` | `member_id` PK, `phone` UNIQUE, `first_name`, `gender`, `group_kind_pref`, `photo_key` | Everything personal. Erasure is one DELETE. Women-only preference requires `gender = 'woman'` (CHECK). |
| `session`, `session_token` | One row per sign-in (`chain_expires_at`); one row per rotation | Replaces today's single table linked by `replaced_by`. Do this only when auth is touched next. |
| `device` | `session_id` NOT NULL ON DELETE CASCADE, `expo_token` UNIQUE, `platform` | The cascade replaces today's trigger. |
| `consent_record`, `otp_challenge`, `otp_early_status`, `rate_bucket`, `ban`, `ban_pepper_check` | As today, renamed where noted | `ban` replaces `ban_list`. |
| `event_save` | `member_id`, `event_id`, PK both | Drives reminders. |
| `follow` | `member_id`, `organiser_id` or `series_id` (exactly one) | "New date from a host you follow." |
| `going_alone` | `member_id`, `event_id`, PK both; `tell_host` (0 or 1), `created_at` | "N going alone through Turnout" (public from 2) and the first names the operator passes to the host. Rows go when the event ends. |
| `reel_save` | As today | |
| `outbound_click` | `event_id`, `member_id` (nullable), `anon_id`, `channel`, `ref_code`, `at` | Attribution: the day-90 measure and the basis of host billing. Index `(event_id, at)`. |
| `booking_answer` | `member_id`, `event_id`, PK both; `is_booked` (0 or 1), `answered_at` | "Did you book?" after a tap on Book. The member's word, never proof of payment; `booking` stays free for selling tickets ourselves. |
| `rsvp` | `member_id`, `event_id`, PK both; `instagram`, `created_at`, `host_id`, `day`, `shared_at`, `passed_at`, `left_at` | "I'm coming" to an event with no booking page. `shared_at` is the consent to give the host the details, for that `host_id` and `day` only, `passed_at` the hand-over, `left_at` coming off the list after it. Not a booking. |
| `view_log` (built 2026-12-23) | `day`, `kind`, `target_id`, `viewer`, `source`, all five the PK; `viewer_area`, `n` | People per event, host and reel, for host numbers. `viewer` is a code for one day, so no row points at a member and erasure has nothing to do here. Total up old days at about 5 million rows. |
| `view_salt` (built 2026-12-23) | `day` PK, `salt` | The random value behind the day's codes. Deleted when the day is over. |
| `search_log` (built 2026-12-23) | `id` PK (made by the client), `at`, `text`, `results`, `place` (app, map), `searcher_area`, `opened_event_id` | What people look for and we do not have. No member on the row. Kept a year. |
| `member_location` (built 2026-12-23) | `member_id` PK, `lat`, `lng`, `accuracy_m`, `area`, `at` | The last place only, rounded to about 110 m. Not in `member_private`, because it is optional and has its own delete. |
| `attendance` | `event_id`, `member_id`, `method` (self_report, door_code, host_marked), `at`; UNIQUE (`event_id`, `member_id`) | "Did you go?" and the passport. A door code makes it verified. |
| `review` | `event_id`, `member_id`, `attendance_id`, `rating` 1 to 5, `newcomer_friendly` (yes, somewhat, no), `was_welcomed`, `would_return`, `body` (up to 500 characters), `state` (visible, hidden, removed), `host_reply`, `host_replied_at`; UNIQUE (`event_id`, `member_id`) | Requires an attendance row, so only people who went can review. Hidden and removed reviews are kept for moderation. |

Review rollups (the organiser's and series' rating and newcomer-friendly share) are a query over `review` joined to `event`. Cache them on `organiser` only if a page measures slow, with one writer.

### Money: pricing and gating (when something is paid)

No tables until the first paid feature ships. When one does:

| Table | Key columns | Notes |
|---|---|---|
| `subscription` | `member_id` or `organiser_id` (exactly one), `plan_key`, `state` (trialing, active, past_due, cancelled), `current_period_end`, `provider`, `provider_ref` | What was bought. The payment provider stays the source of truth for money; a webhook updates this row. |
| `entitlement` | `member_id` or `organiser_id`, `feature_key`, `limit_value` (nullable), `granted_until`, `source` (plan, trial, promo, partner, operator) | What a subject may use. A plan grants a set; a promo or partner deal adds to it. |
| `placement` | `event_id` or `series_id`, `slot` (list_top, map_pin, weekly_pick), `starts_at`, `ends_at`, `paid_by_organiser_id` | A featured slot. Always labelled in the UI. |

Rules:

- Code calls one function, `can(subject, featureKey)`, which reads `entitlement`. Nothing compares plan names.
- Plans live in code as a map from `plan_key` to feature keys and limits. A price change does not touch features.
- A host is a member. `organiser_member(organiser_id, member_id, role)` links a signed-in member to the hosts they run, so host tools, billing and reviews replies all hang off the same account.

### Go-together (when it returns)

Not in the baseline: the guide-first rewrite removes go-together from `main` (see [`../product/go-together.md`](../product/go-together.md)). When it is rebuilt, these are the tables, carrying the fixes from the schema review:

- `plan(member_id, event_id, group_kind, state, end_reason, snap_title, snap_starts_at, snap_venue_name, snap_lat, snap_lng)`. A partial unique index allows one live plan per member per event. `state` has a single `in_group`; the group's stage comes from the group.
- `ticket_proof`: several attempts per plan, with at most one pending or approved (partial unique).
- `event_group(event_id, group_kind, state, cafe_*, meet_at, locked_at, revealed_at, finished_at, feedback_closed_at)`.
- `group_membership(group_id, plan_id, member_id, member_ref, joined_at, left_at, leave_reason, last_seen_at, checked_in_at)`. It is the only record of who is in a group:
  - Composite foreign keys tie the plan and the group to the same event and kind.
  - A partial unique index allows one current membership per plan.
  - `plan.group_id`, `thread_presence` and `feedback_close` are gone.
- `message`, `downvote`, `met_edge(member_a_id, member_b_id)`, `report`.

### Delivery and operations

`notice` (the outbox, deduplicated by milestone key), `push_delivery`, `operator_action`, `scheduler_lease`, `ticker_step` and `alert_sent` stay as today. New notice kinds for the guide: `event_reminder`, `new_date_from_followed`, `review_request`, `host_reply`, `event_changed`, `event_called_off`.

## Kept on purpose

- **ULID text keys.** They are opaque, sort by time and can go in URLs. Integer keys plus a public id would double what every route translates.
- **ISO text times.** They sort correctly, read in a shell, and there are 162 write sites. Integer milliseconds would buy nothing measurable at this scale.
- **The category vocabulary in `@turnout/contract`,** shared with the app. A lookup table would make two sources of truth.

## Build order

1. Fresh baseline:
   - `STRICT` everywhere, and CHECKs instead of triggers.
   - The renames: `event` everywhere and no `show`, `event_group`, `group_membership`, `ban`.
   - The `src_` and `snap_` prefixes.
   - Drop `venue.aliases`.
   - `city`, seeded with Hyderabad; `venue.city_id`; areas keyed by city.
2. The `event` and `listing` split, plus `source` with its terms state. BookMyShow is disabled.
3. `organiser`, `organiser_contact`, `series`, and the newcomer fields.
4. `tag` and `event_tag`, seeded from today's categories and source tags. "Near me" uses venue points.
5. `event_save`, `follow`, `outbound_click`.
6. `attendance` and `review`.
7. Money tables, when the first paid feature is chosen.

Step 0, before step 1, is the removal. Tag `archive/go-together`, then:

- Delete what touches the database: go-together routes, DB files, ticker passes, tables, admin pages, app screens, e2e and Maestro flows.
- Park what does not: `src/social/model/`, the go-together schemas and rules in `packages/contract`, and the app's pure models and prop-driven components. Parked code is not imported by any route but keeps its tests. The rule and the recovery recipe are in `AGENTS.md` under "Parked: go-together".
- Shared parts stay live: sign-in, sessions, devices, notices, consent, deletion, account reports and bans, the ticker, reels.

The baseline replaces the migration history. `STEPS` starts empty again, and `migrate` refuses a database made by the old schema with a message saying to start from a fresh file. Moving the production database is a separate, operator-approved step: the events re-sync, and test accounts sign in again.

Each step is one commit that passes `bun run check`. A bug fix gets a failing test first.
