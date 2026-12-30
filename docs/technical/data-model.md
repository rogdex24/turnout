# Data model, pipeline and output shapes

Companion to `SPEC.md`. Section numbers here are referenced from the spec and are
stable; do not renumber.

---

## 1. Conventions

- **Time.** All timestamps stored as UTC ISO 8601 with an explicit `Z`. All
  display and all date filtering happen in `Asia/Kolkata`. Never store a naive
  local time. "This weekend" means Friday 00:00 IST to Sunday 23:59 IST.
- **Money.** Prices are rupees as `REAL`. `listing.src_price_min` is the lowest
  price as the source gave it. `event.price_min` is the price for one person: with
  tickets it is worked out from them at ingest (`ticketPrices` in
  `packages/contract/price.ts`, called by `src/catalog/price.ts`), without them it is
  the source's number. It is null when the price is unknown, and when every ticket is
  for a couple or a group. `is_free` is a separate boolean, not
  `price == 0`, because "free entry, pay for food" and "price unknown" are
  different states.
- **IDs.** `TEXT` primary keys. `venue`, `source`, `listing`, `event` and the
  social tables (section 13) use lowercase ULIDs, so id order is time order
  where a cursor pages on it. `raw_payload`, `sync_run` and `mute_rule` use
  `randomUUID()`.
- **Enums.** Stored as lowercase kebab-case `TEXT` with a `CHECK` constraint.
  Never integers; readable rows are worth more than four bytes. A row's
  lifecycle column is `state`, a type column `kind`, a flag `is_*`, a time
  `*_at`, and a value copied from a source `src_*`. Every table is `STRICT`, and
  rules are `CHECK` constraints, not triggers.
- **Nullability.** On `listing`, the source's identity, `src_title`,
  `src_starts_at`, `src_url`, the content hash, the state and the bookkeeping
  times are non-null. Descriptive fields (description, end, venue, address, point, price,
  image, organiser) are optional, because real sources are incomplete and
  holding an event back for a missing end time is worse than publishing
  without one.
- **Never delete.** Listings that vanish from a source before they start, and events with no live
  listing left, are marked `state = 'delisted'`, not removed. Deleting loses the audit trail and breaks
  already-shared links.

## 2. Digest issue (Phase 0 archive shape)

Phase 0 writes no code, but it must record issues in this shape so Phase 1 can
import them. A Google Sheet with these columns is sufficient. One row per pick,
seven rows per issue.

| Column | Type | Notes |
|---|---|---|
| `issue_week` | date | Monday of the digest week, `YYYY-MM-DD` |
| `pick_rank` | int | 1 to 7, the order in the post |
| `title` | text | As the operator wrote it, not as the source wrote it |
| `starts_at_local` | text | `YYYY-MM-DD HH:mm` in IST |
| `venue_name` | text | Free text in Phase 0, resolved to a venue in Phase 1 |
| `area` | enum | From section 4 |
| `category` | enum | From section 4 |
| `price_text` | text | `Free`, `₹500`, `₹500-1500` |
| `source_url` | url | Where the reader books or reads more |
| `editor_note` | text | The one sentence of opinion. Mandatory. |
| `published_at` | timestamp | When the Channel post actually went out |

`editor_note` is the whole point of the digest and the only column a machine can
never fill. If a pick has no note, it is not a pick.

## 3. `listing` and `event`

A **listing** is what one source printed about one occurrence, kept as printed.
An **event** is the one row everything else points at: plans, groups, reels,
public pages and the API. Dedupe decides which listings are the same show and
links them to one event; one of them is its **primary** listing, and the event's
fields are copied from it. `listing` and `source` live in
`src/ingestion/schema.ts`, `event` in `src/catalog/schema.ts`.

### `listing`

| Field | Type | Null | Notes |
|---|---|---|---|
| `id` | text | no | ULID |
| `source_id` | text | no | FK `source.id` |
| `src_event_id`, `src_slot_id` | text | no | The source's own id and the occurrence within that record. Unique with `source_id`. |
| `event_id` | text | yes | FK `event.id`. The dedupe decision. Null only between storing and resolving in one run. |
| `is_primary` | int | no | 0/1. At most one per event (partial unique index), and only with an `event_id` (`CHECK`). |
| `state` | text | no | `active` or `delisted` |
| `src_slug`, `src_title`, `src_description` | text | | As the source wrote them. The slug is not unique; a page looked up by slug is the one date still to come, or the last one when all are over, and a 404 when two or more are to come. |
| `src_starts_at`, `src_time_kind`, `src_ends_at` | text | | UTC ISO 8601. A date-only show starts at IST midnight and has no end (`CHECK`). |
| `src_venue_name`, `src_address` | text | yes | |
| `src_lat`, `src_lng` | real | yes | The source's point. Only venue resolution reads it; the map and "near me" read the venue's point. |
| `src_categories`, `src_tags` | text | no | JSON arrays (`json_valid`) |
| `src_price_min`, `src_is_free` | real, int | | Rupees, null when unknown; 0/1 |
| `src_tickets` | text | no | JSON array of `{name, price, sold_out}` in the source's words and order (`json_valid`), at most 12. `[]` when it lists none. A run that could not read them leaves them as they were. District only. |
| `src_url`, `src_image_url`, `src_organiser` | text | | Booking link (required), image link, organiser as printed |
| `venue_id` | text | yes | FK `venue.id`, resolved at ingest from the venue name |
| `category`, `area` | text | no | Sections 4.1 and 4.2, decided once at ingest |
| `content_hash` | text | no | Hash of the stored fields, so `updated_at` moves only when the record changed |
| `missed_runs` | int | no | Successful runs of its source in a row that did not list it, counted only until it starts |
| `first_seen_at`, `last_seen_at`, `last_seen_run_id`, `updated_at` | text | no | `last_seen_run_id` is FK `sync_run.id` |

### `event`

| Field | Type | Null | Notes |
|---|---|---|---|
| `id` | text | no | ULID. The public id in URLs and the id the app API calls a show. Kept across runs while any of its listings stays in the group. |
| `title`, `description` | text | | From the primary listing |
| `starts_at`, `time_kind`, `ends_at` | text | | Same rules as the listing |
| `venue_id` | text | yes | FK `venue.id` |
| `category`, `area` | text | no | |
| `price_min`, `is_free` | real, int | | The lowest price that lets one person in, whoever they are, and whether anyone can go alone without paying. Decided from `tickets` when there are any, so a free women's ticket next to a paid one is not a free event. Else the price stated by the listing the event is sold on (8.3). |
| `tickets` | text | no | The `src_tickets` of the listing the event is sold on (8.3) |
| `booking_url`, `image_url` | text | yes | The link and the cover of the listing the event is sold on (8.3), so the price, the page and the picture are one site's |
| `origin` | text | no | `source`, `organiser`, `operator` or `member`. Sync makes `source` events only. |
| `state` | text | no | `pending_review`, `active`, `delisted` or `cancelled` |
| `organiser_id` | text | yes | FK `organiser.id`. Sync maps the primary listing's `src_organiser` once, while this is null, and never changes it after; the operator may set it |
| `series_id` | text | yes | Set by the operator. A composite FK `(series_id, organiser_id)` to `series(id, organiser_id)` and a `CHECK` keep it on the event's organiser |
| `newcomer_note` | text | yes | The operator's note for this date. Overrides the organiser's `newcomer_note` on the event page |
| `find_us` | text | yes | How to find the host on this date, at most 120 characters (`CHECK`). Overrides the organiser's `find_us`. Sync clears it when the event moves to another place; another spelling of the same venue is no move |
| `merged_into` | text | yes | FK `event.id`. Set on a `delisted` event whose last listing dedupe took into another event. The ticker moves the plans members had to that event |
| `created_at`, `updated_at` | text | no | `updated_at` moves only when a copied field changed |

**State semantics.** A listing is `active` while its source lists it. After two
successful, healthy runs of that source without it, sync marks it `delisted`. A
source that failed or is unhealthy never delists its listings. Sources stop
printing an event once it has happened, so a listing that has started is left
as it is, and one that started more than a day ago is not resolved again unless
it moves to a new date. A past event stays listed for its reviews, and every
list and count of what is to come has its own date. A listing is
**live** when it is active and its source is enabled. A `source` event is
`delisted` only when no live listing remains, and comes back under the same id
when a source lists it again.

**Views.** `event_summary` (`src/web/schema.ts`) is each event with its primary
listing's source key, slug, venue name, address and labels. A page names the host from `organiser`, never the name the listing printed (`src_organiser`).
`listable_event` is `event_summary` filtered to what the public may see: state
`active`, a venue, at least one live listing, and not muted. Every public
surface reads `listable_event`, and `src/admin/reasons.ts` names the rule that
hides an event, checked against the view by `test/adminReasons.test.ts`.

**Indexes.** On `event`: `(starts_at, id)`, `(category, starts_at, id)` and
`(area, starts_at, id)`, `(organiser_id, starts_at, id)` and `(series_id, starts_at, id)`, each partial on `state = 'active'`, and `(venue_id)`.
On `listing`: unique `(event_id) WHERE is_primary = 1`, `(event_id)`,
`(source_id, state)`, `(src_slug)`, and unique
`(source_id, src_event_id, src_slot_id)`.

## 4. Enums

### 4.1 `area`

Ordered roughly west to east, which also happens to be IT corridor first.

```
gachibowli, madhapur, hitec-city, kondapur, financial-district, nanakramguda,
kokapet, manikonda, tolichowki, jubilee-hills, banjara-hills, film-nagar,
somajiguda, begumpet, ameerpet, punjagutta, khairatabad, kukatpally, miyapur,
nizampet, bachupally, secunderabad, marredpally, kompally, alwal, uppal,
nacharam, lb-nagar, dilsukhnagar, old-city, charminar, mehdipatnam,
attapur, shamshabad, sangareddy, other
```

`other` is legal but is a smell. If more than 8% of published events are `other`,
the list needs extending. Track this as a pipeline metric.

### 4.2 `category`

```
comedy, music, theatre, workshop, sports, food, nightlife, community, kids,
film, other
```

One per event, decided by `classify` in `packages/contract/category.ts` when
sync stores a listing. The source's labels decide first, then words in the title,
then the venue's name. The venue counts only where it has one kind of evening: a
comedy club or theatre, and Hard Rock Cafe. An exhibition centre does not, since
HITEX has concerts too. AllEvents' labels are asked last (`fallbackKind`, see 6.2),
because they are too noisy to go before a title. When nothing says, the kind is
`other`: a wrong kind is worse than none. Changed rules reach an upcoming event at the next sync that
sees it. Past events keep what they had.

### 4.3 Tags

Many per event, in six facets, beside the one category. The vocabulary is code
(`src/catalog/tagVocabulary.ts`), seeded into `tag` on every migrate: a tag
removed from the code is deleted with its `event_tag` rows. Each `tag.id` is
`facet:slug` (`skill:beginner`), fixed like the city's id.

| Facet | Slugs |
|---|---|
| `activity` | running, cycling, trekking, yoga, dance, board-games, quiz, open-mic, karaoke, pottery, painting, book-club, writing, photography, walks, networking, tech, chess, volunteering |
| `audience` | solo-friendly, family, women, students, professionals, lgbtq, trade (labelled Trade and jobs; the app lists these apart: trade fairs, conferences of one profession, job drives, sales) |
| `skill` | beginner (labelled Beginner-friendly), all-levels, intermediate, advanced |
| `language` | english, hindi, telugu, urdu, tamil, kannada, malayalam |
| `setting` | outdoor, rooftop, cafe |
| `access` | women-only, adults-only, members-only, wheelchair |

Sync decides an event's tags from its primary listing's categories, source tags
and title, every rule that matches, and replaces the event's `event_tag` rows.
Serving never re-derives them. `event_tag` is keyed `(event_id, tag_id)` with an
index on `(tag_id, event_id)` for the filter.

### 4.4 `extraction_method` and trust

Not stored: no column holds the method today. The agent source
(`src/ingestion/agent/`) publishes a record only after `verify.ts` finds its
evidence on a page we fetched, and quarantines the rest. The table is the
policy for when a method becomes a column.

| Method | Auto-publish | Review required |
|---|---|---|
| `api` | yes | no |
| `html` | yes | no |
| `submitted` | no | yes, always |
| `caption` | no | yes until measured accuracy exceeds 95% |
| `vision` | no | yes, always |
| `manual` | yes | no |

## 5. Supporting entities

### `city`
`id`, `slug`, `name`, `timezone`, the bounding box (`min_lat`, `max_lat`,
`min_lng`, `max_lng`) and the centre (`centre_lat`, `centre_lng`), with `CHECK`s
that the box is a box and the centre is inside it. Seeded with Hyderabad
(`src/catalog/city.ts`), the only city for now.

### `venue`
| Field | Type | Notes |
|---|---|---|
| `id` | text | ULID |
| `city_id` | text | FK `city.id` |
| `name` | text | Display name |
| `name_key` | text | Normalised name, unique per city. How a listing's venue name finds its row. |
| `area` | text | Enum |
| `address` | text | Free text |
| `lat`, `lng` | real | Both or neither (`CHECK`). Set exactly when `geocode_state` is `resolved`, `approximate` or `manual` (`CHECK`). Only a point inside the city box and off the centre placeholder is stored as exact. |
| `geocode_state` | text | `pending`, `resolved`, `approximate`, `failed`, `manual` (`CHECK`) |
| `geocode_source` | text | `source`, `nominatim`, `google`, `area`, `manual` (`CHECK`) |
| `geocoded_at` | text | |
| `created_at`, `updated_at` | text | |

Geocode **venues, not events**. Roughly 300 venues cover the large majority of
Hyderabad events, so the geocoding bill is paid once and the map is free
afterwards. Never geocode per event. Automation never overwrites a `manual`
venue. The map, "near me" and distance sorting read the venue's point only, and
only when it is `resolved` or `manual`.

### Sources and runs
`source` holds one row per feed: `key` (the adapter's name in
`src/ingestion/sources/registry.ts`), `kind` (`api`, `scrape`,
`host_submitted`, `manual`), `terms_state` (`allowed`, `partner`, `restricted`)
and `is_enabled`. A `CHECK` keeps a restricted source disabled. A disabled
source is never fetched, and its listings stop counting as live, so its events
leave the public view without losing a row. BookMyShow is seeded `restricted`.
A new adapter is seeded in `SEEDED_SOURCES` (`src/ingestion/schema.ts`).

`sync_run` holds one row per sync (`state`, listing counts, error), and
`sync_run_source` one row per source per run (`outcome` is `ok`, `unhealthy`,
`failed` or `skipped`), which is what source health reads.

### `raw_payload`
`id`, `sync_run_id`, `source`, `source_event_id`, `fetched_at`, `body` (text),
`content_hash`. An unchanged payload is not stored again. Rows older than 30
days are deleted, except the newest one for each record. When a parser is
wrong, the fix is replaying stored payloads, not re-crawling and hoping the
source still has the page.

### `post` and `post_event`
`src/ingestion/posts.ts` owns them. `post` is a host's post that waits for a person: `id`,
`url` (unique, one address however it was shared), `host` (as typed), `caption` (as pasted),
`posted_at`, `state` (`waiting`, `approved`, `rejected`), `decided_at` (set exactly when it is
not waiting, `CHECK`) and `created_at`. What we read out of the caption is never stored:
`caption.ts` works it out on each read. `post_event` (`post_id`, `event_id` unique) says which
events a person made from a post, because one post can announce several dates.

`post_sent` (`post_id`, `code` unique, `find_us`, `comes_alone`) is what a host added when they
sent the post from `/list-your-event`. `code` is the address of their private page. The post's
`url` ends in `#sent-<code>`, so it never takes the place of the real post.

### `instagram_account`
`src/ingestion/instagram.ts` owns it: the hosts' accounts whose posts are read once a day. `name`
(primary key, lower case, `CHECK`), `added_at`, `last_read_at` (the last read that worked) and
`last_failure` (why the newest try did not, in our own words, null once one works). Removing an
account deletes the row and leaves its posts. No raw answer, picture or count is stored.

### `ad_host` and `ad_search`
`src/ingestion/ads.ts` owns them. `ad_host` is an advertiser whose ads name Hyderabad: `page_id`
(primary key, the id of its Facebook page), `name`, `instagram` (lower case, `CHECK`, null until an ad or
a person gives it), `ad_url` (one ad), `words` (the first 160 characters of that ad), `found_at` and
`rejected_at` (when a person said "Not for us"; the row stays, to keep its ads out). An advertiser we
follow keeps its row too, to know its page when an ad gives no Instagram name. Its ads wait in
`post`, whose `url` says that they are ads. `ad_search` has a row per search: `query` (primary key),
`last_worked_at` and `last_failure`. No raw answer, picture, count or spend is stored.

### `mute_rule`
`id`, `field` (`category`, `source`, `venue`, `area`, `title`), `value`,
`note`, `created_at`. Decides what is served; sync still ingests everything.

### `organiser`, `organiser_contact` and `series`
`src/catalog/organiser.ts` owns them.

`organiser` is the host: `id` (ULID), `name`, `slug` (unique, lowercase letters,
digits and hyphens, `CHECK`), `instagram` (the handle), `website` (http or https,
checked by the admin), `is_partner`, and the newcomer fields: `newcomer_note`,
`skill_level` (`none_needed`, `beginner`, `mixed`, `experienced`), `what_to_bring`,
`typical_size` (`small`, `medium`, `large`), `languages` (a JSON array), `food`
(`veg_only`, `veg_available`, `none`), `alcohol` (`none`, `served`), `taking_part`
(`watch_ok`, `everyone_joins`) and `find_us`, one public line of at most 120
characters on how to find the host at the door. Null means that nobody has said.
`find_us_checked_at` is set when the operator writes a new line or presses "Still
right", and a line checked more than 60 days ago is not shown. `find_us_venue_id` (FK
`venue.id`, set exactly when `find_us` is) is the place the line is about, and an event at
another place does not show it. The admin refuses a
line with a phone number or an email address. Sync
creates a row from a host name (`name` and `slug` only, the slug from
`organiserSlug`) and never updates one, so every other field is the operator's.
The public page is `/o/<slug>`, shown once the host has at least one event in
`listable_event`.

`organiser_contact` (`organiser_id`, `contact_name`, `phone`, `email`) is how the
operator reaches a host. No public page, feed or API reads it.

`series` is a recurring event: `organiser_id` (not null), `title`, `rule_text`
("every Saturday, 4 pm"), `default_venue_id`, `state` (`active`, `paused`,
`ended`). Its dates are `event` rows with `series_id` set.

### `edition` and `edition_item`
`src/catalog/edition.ts` owns them. An edition is a few events picked by hand, each
with a line: `kind` is `weekly` (at most 5 events, no title of its own) or
`collection` (at most 12, with a title). `slug` is its address, `/picks/<slug>`, and
never changes. `first_day` and `last_day` are days in India. `state` is `draft` or
`published`. `edition_item` has `position` and `line` (1 to 160 characters), and an
event is in an edition once. `src/web/editions.ts` leaves out an item that is not in
`listable_event`, has started, or is outside the days. There is no
`digest_issue` or `digest_pick` table.

### `city_place`
`src/catalog/cityPlace.ts` owns it. A place is somewhere to go on any day, and no
`venue`: a venue is where an event is, and comes from sync. `slug` is its address,
`/places/<slug>`. `kind` is from a fixed list in `packages/contract/places.ts`,
`area` is the house area, and the point is inside the Hyderabad box with a
`point_source` of `wikidata`, `osm` or `manual`. `line`, `alone` and `heads_up` are at most
140 characters. The photo's columns (key, size, author, licence, source page) are all set
or all null. A `CHECK` lets `state` be `published` only with a line, `alone`, `checked_at` and a
photo. `edited_at` is set when the operator saves or publishes, and the import then
leaves the row alone. There is no column for hours, a fee or a rating.

## 6. Source registry

Fetch schedule is deliberately modest. Events do not change minute to minute and
polite crawling is what keeps sources from blocking.

### Tier A: structured ticketing platforms
Cheap, reliable, and where coverage comes from on day one. Nobody chooses the
product for these, because they are already discoverable.

| Source | Method | Frequency | Notes |
|---|---|---|---|
| District (Zomato) | JSON endpoints behind the web app | 4x daily | Insider.in folded into District; do not build a separate Insider adapter without checking it still serves distinct inventory. |
| BookMyShow | JSON endpoints behind the web app, events vertical only | 4x daily | Skip the movies vertical entirely in Phase 1. Cinema listings are enormous, low value for the ICP, and would drown everything else. |
| AllEvents.in | HTML, Hyderabad city page | 2x daily | High spam rate. Needs an aggressive junk filter, see 6.1. |
| Townscript | None | None | Shut down in December 2026; the adapter is removed (`DECISIONS.md`, 2026-12-08). |
| MeraEvents | HTML | daily | Locally strong, dated markup. |
| Luma (lu.ma) | Public discover pages | 2x daily | Best single source for tech and startup meetups. |
| Meetup | Official API | daily | Low volume in India, but the API is free and stable. |

Minimum for the Phase 1 gate: six of these seven working.

### Tier B: venue and institution sites
Medium effort, medium value. Phase 2 onwards.

Lamakaan is live, from the programme it publishes for programs. See 6.3.

Not built: Ravindra Bharathi, Shilpakala Vedika, Phoenix Arena, Prism, Hard Rock
Cafe Hyderabad, Heart Cup, Krishnakriti and similar festival sites, Goethe-Zentrum,
Alliance Française Hyderabad, State Gallery of Art, Salar Jung Museum, university
fest microsites (BITS, IIIT, HCU, Osmania).

### Tier C: Instagram long tail
Highest effort, and the only tier that makes the product hard to copy. Phase 3.

Roughly 40 accounts across: cafes running open mics, comedy producers, flea
market and pop-up organisers, run and cycling clubs, indie music promoters,
board game and chess collectives, book clubs, art spaces, and the established
Hyderabad city pages. The operator keeps the list on the admin's To review page
(`instagram_account`), which shows when each was last read, why its own read failed, and
how many were not read for two days, so a silently dead account or a stopped daily
run is visible rather than invisible. New hosts for that list come from the ads that name
Hyderabad (`ad_host`), which are searched once a week.

### 6.1 Junk filter (applies to Tier A HTML sources)
Reject before storage when any of these hold:
- Title matches known spam patterns: astrology, "make money", "distance MBA",
  webinar-with-certificate listings, or the same title posted at more than 12
  distinct venues.
- The title is an advertisement (`isAdvertisement` in `sources/shared.ts`, for
  AllEvents and MeraEvents): the best training institute, a site visit, selling
  a car for scrap, a college's presentation, admissions, an entrance or
  scholarship test, a doctor's hours, a streaming release.
- AllEvents: the title, without a phone number, has at most two Latin letters or
  digits and nothing else.
- Any source: the cleaned title has no letter or digit of any script, for example
  one that was only a phone number (`hasWords` in `sync.ts`).
- AllEvents: the listing's own words put it in another state or country. Its page
  says "Hyderabad, TS" for every event and gives a place it cannot find the
  nearest address it knows, so only the venue's name and the street line count.
  "Sindh" or "Pakistan" at the end of the venue's name is enough. Otherwise the
  point must also be outside the city's box, and the address must end in another
  state or have a PIN code that does not start with 50 (Telangana). An address
  from before 2014, "Andhra Pradesh 500084", is ours.
  "Tiruvannamalai" is named in the code, because its address was a made-up one.
- The event is online-only with no Hyderabad venue.
- `starts_at` is more than 400 days in the future or in the past.
- The organiser has more than 50 listings in a single week.

What we are not sure of stays: a short title, a home address, a title in any
language. A held record still counts in `sync_run_source.items_fetched` and not in
`occurrences`, so the admin's run page shows how many were held. An event already
stored is delisted after two runs without it, like any other.

`12:00 AM` on AllEvents means whoever posted it gave no time, so the event is
date-only. A District start at midnight with no end is read the same way (a day
pass). MeraEvents' midnight starts have an end days later and stay as they are.

### 6.2 What AllEvents' own list adds

The city page holds a list in its script, `_this.events_data`. We read the host,
the end and the labels from it, by event id. A field that is missing or broken
costs only itself.

`start_time` and `end_time` are the clock in India written as if it were UTC. The
end is stored only when all of these hold. Otherwise it is null.

- `start_time` is the start we read from the card.
- The card names one date. With "+ 2 more" the end is the last date's start.
- The end is more than an hour after the start. One hour is the site's own filler.
- The end is not 11:59 PM, which says a day and not a time.
- The end is less than 18 hours after the start and before noon of the next day. Or
  it is a fair: it opens by noon, closes later in the day than it opened, and lasts
  less than 7 days.

`custom_params.merged_lookup` is a list of labels, the closest first. The first one
in `LABEL_KINDS` is the kind of an event whose title and venue say nothing. Labels
are not stored in `src_categories` or `src_tags`, so no tag comes from one.

The poster comes from the page's JSON-LD. It links to a resized AVIF copy whose last
part is the original's address in base64. We store the original, a JPEG, because
link previews do not show AVIF. When that part cannot be read we store the copy.

### 6.3 Lamakaan's own programme

`https://lamakaan.com/events.json`, one request in each run, for today and the 89 days
after it in India (the feed takes 92 at most). Its `robots.txt` and `llms.txt` welcome
programs. The run fails, and nothing is delisted, when the answer is not the feed or
when more than half of its events cannot be read. One bad event costs only itself.

- **Key.** The event's id, and the day of the start in India as the slot. An event that
  moves keeps its listing.
- **Venue.** The name and address come from the feed. The point is the one in `llms.txt`.
- **Price.** The feed has none, so it is unknown. We never say free, although the
  site says that most events are. A copy on another site that states an amount brings its
  price, page and picture (8.3).
- **Booking.** The feed has no booking field either, and an event's link is its page in the
  programme. The app still says "Book on lamakaan" and asks "Did you book?". Open point,
  see `decisions.md`, 2026-12-29.
- **Kind.** Hosts type `type` by hand. `LABEL_KINDS` turns it into one of our kinds, which
  is stored as the listing's category in place of the label, so no tag comes from it.
  "Open Mic" alone gives none, because it can be poetry, music or jokes.
- **Host.** `organizer` is often a private person who booked the room once, and nothing in
  the feed tells a person from a club. So an event gets a host only when Lamakaan
  itself is the host. Any other name is dropped before anything is stored, the raw
  record too. The operator can set a club as the host in the admin.

## 7. Pipeline

Stages, in order. Each stage is a pure function over the previous stage's output
so any stage can be replayed from `raw_payload`.

1. **fetch.** Per-source adapter, rate limited to 1 request per second, honest
   user agent with a contact URL, stores `raw_payload`. Skips on unchanged
   `content_hash`.
2. **parse.** Source payload to `RawEvent`. No normalisation, no judgement.
   Parser errors are recorded per record, not thrown for the run.
3. **normalise.** Dates to UTC from IST, prices to paise, category mapped through
   a per-source lookup, `is_free` derived, title cleaned per 8.1, description
   summarised to 400 chars.
4. **resolve venue.** Match the venue name against `venue.name_key`
   (case-folded, punctuation-stripped). No match creates a `venue` row with `geocode_state = 'pending'`.
5. **dedupe.** Section 8.
6. **review.** Phase 3 only. Rows with `review_state = 'pending'` stop here.
7. **store.** Upsert the listing on `(source_id, src_event_id, src_slot_id)`. Bump `last_seen_at`. Any
   listing that has not started and was not seen for two consecutive runs on a source that succeeded gets
   `state = 'delisted'`. Then resolve: dedupe links every live listing to an
   event (section 8), and an event with no live listing left is delisted.
8. **publish.** Recompute the ISR pages, sitemap, JSON feed and ICS feeds.

Run budget: under 10 minutes end to end. If it exceeds that, the fix is fetching
fewer pages, not adding concurrency.

## 8. Deduplication

The single most important correctness problem in the product. One comedy show
appears on District, BookMyShow, AllEvents, the venue's Instagram and the
comedian's Instagram. Rendering it five times makes the site look broken and the
visitor does not come back.

### 8.1 Title normalisation
The stored title is the source's, through `cleanTitle` (`sources/shared.ts`): no
"presents", no phone number, no "##", "!!!" or loose "|" at the ends. "C#" and
"#1" keep their hash. The rest of this section is for comparing only.

Before any comparison, lowercase, strip punctuation and emoji, collapse
whitespace, and remove these noise patterns:
- Promoter framing: `presents`, `present`, `in association with`, `powered by`,
  `feat.`, `ft.`, `live in concert`, `live in hyderabad`, `hyderabad edition`
- Date and time fragments embedded in the title
- Venue name if it appears in the title and matches the venue field
- Trailing `| Hyderabad`, `- Hyderabad`, `@ <venue>`

### 8.2 Matching, in order
1. **Exact source match.** Same `(source_id, source_event_id)` is an update, not
   a duplicate. Handled at upsert.
2. **Strong match.** Same resolved `venue_id`, `starts_at` within 90 minutes, and
   normalised title similarity (Jaro-Winkler) at or above 0.82. Same group.
3. **Venue-name fallback.** When `venue_id` is unresolved on either side, require
   venue name similarity at or above 0.85 plus the same conditions as 2.
   A date-only listing matches another of the same day, and a timed one only when
   that starts at exactly midnight: one source's "12:00 AM" is another's day with
   no time.
4. **Embedding fallback.** For titles that differ in wording but not meaning
   (`Kenny Sebastian Live` vs `Non Biological Kenny Sebastian`), embed
   `"{title} | {venue} | {date}"` and group at cosine similarity at or above
   0.90, constrained to the same calendar day and the same venue. Embeddings are
   computed once per event and stored as a blob on the row. No vector database.
5. Everything else is distinct.

### 8.3 Primary listing
Within a dedupe group, the primary listing is the one with a real venue, then
from the most trusted source (`sourceTrustTier` in
`src/catalog/listability.ts`; a venue's own programme comes first), then the earliest `first_seen_at`. The group's
event takes its fields from the primary listing, except what it costs and where to get in.

Those come from one listing, the one the event is sold on: its tickets, price, link and
cover together. It is the first that has named tickets. When none has, it is the primary
if that has a price or says free, else the first that states an amount, 0 included. A
listing that says free without an amount is not used, because Communitie does that when
it gives no price. When nobody states anything it is the primary. `event_summary` names
its site as `link_source`, which is what the API, the map and the app show as the source.
`source` stays the primary's, for mute rules and the source filter.

The other listings stay in the database, linked to the same event, so the admin
shows every place the show is listed and the event stays live while any of them
does. A group keeps the event id one of its listings already had, so a public
link and a member's plan survive a change of primary.

### 8.4 Acceptance
Manual audit of 100 random published events in a week finds fewer than 5 visible
duplicates. Run this audit before declaring Phase 1 done, and monthly after.

## 9. Instagram and vision extraction (Phase 3)

**Do not use OCR.** Tesseract fails on event posters: stylised type, text over
photography, low contrast, mixed scripts. Send the image to a vision model and
ask for structured output directly. One call, better accuracy, less code.

Order of attempts per post, stopping at the first success:
1. **Caption parse.** Most organisers put the date, time and venue in the
   caption. Cheapest path, no image cost, `extraction_method = 'caption'`. Built with plain
   rules and a person who approves (`src/ingestion/caption.ts`, the admin's To review page).
   Nothing below is built.
2. **Vision extraction.** Send the image with a strict JSON schema.
   `extraction_method = 'vision'`.
3. **Discard.** Not every post is an event. Most are not.

Extraction output schema:

```json
{
  "is_event": true,
  "title": "string",
  "starts_at_local": "YYYY-MM-DD HH:mm or null",
  "ends_at_local": "YYYY-MM-DD HH:mm or null",
  "venue_name": "string or null",
  "area_hint": "string or null",
  "price_text": "string or null",
  "is_free": true,
  "category": "one of the section 4.2 enum values",
  "ticket_url": "string or null",
  "languages": ["en"],
  "field_confidence": { "starts_at_local": 0.0, "venue_name": 0.0 },
  "overall_confidence": 0.0
}
```

Rules:
- The model must return `null` rather than guess. Say so explicitly in the
  prompt and reject responses that invent a year not present in the image.
- An event with no resolvable `starts_at_local` is discarded, not held. A poster
  without a date is not usable.
- Anything with `overall_confidence` below 0.75 is discarded before it reaches
  the review queue, to keep the queue under ten minutes a day.
- Everything surviving goes to `review_state = 'pending'`. Model output is never
  auto-published. This is not a temporary caution; it is the design.
- Volume estimate: 40 accounts, roughly 5 posts a week each, so about 200 images
  a week. At current small-model vision pricing this is a few tens of rupees a
  month. Do not architect around this cost.

## 10. Output shapes

### 10.1 JSON endpoint
`GET /api/events` with query parameters, all optional and combinable:
`from`, `to` (ISO dates, IST), `area`, `category`, `free` (bool),
`max_price` (rupees), `lat`, `lng`, `radius_km`, one slug per tag facet
(`activity`, `audience`, `skill`, `language`, `setting`, `access`, section 4.3;
an event must carry every one given, an unknown slug is a 400), `organiser` (a host id),
`q`, `sort`, `limit` (default 50, max 1000; a `q` search answers at most 50), `cursor`. Without `to` the list covers a week; with `organiser` it
covers 400 days, as the host's page does. A `from` before today means today. `group_eligible` is still accepted and ignored.

`lat`, `lng` and `radius_km` go together and order the list by distance. With `sort=time`, the only value it takes, the list
keeps the radius and stays in time order.

`q` (up to 100 characters) searches the next 400 days by title, host, venue, area, kind and description, best match first. The
other filters still apply. "today", "tonight", "tomorrow" and "weekend" are read as dates. When an event has the word "trekking",
a half-typed "trekki" finds what "trekking" finds. The answer is one page of at most 50 with no `next_cursor`. It carries
`total`, how many events matched before that cut (for `closest`, how many are in the answer), and `match`: `exact`, or `closest`
when nothing matched and these are near misses by spelling or by most words. The index is SQLite's FTS5 in TEMP tables on the site's own read-only handle (`src/web/search.ts`), rebuilt when
an event's text changes. The API does not record what was searched; the app and the map do, in `search_log`.


```json
{
  "generated_at": "2026-09-08T12:00:00Z",
  "timezone": "Asia/Kolkata",
  "city": "Hyderabad",
  "count": 50,
  "next_cursor": "01J8...",
  "events": [{
    "id": "01j8x...",
    "url": "https://example.com/e/open-mic-lamakaan-2026-09-12-x7f9k2",
    "title": "Open Mic at Lamakaan",
    "starts_at": "2026-09-12T13:30:00Z",
    "starts_at_local": "2026-09-12T19:00:00+05:30",
    "ends_at": null,
    "category": "comedy",
    "venue": {
      "name": "Lamakaan",
      "area": "banjara-hills",
      "lat": 17.4165, "lng": 78.4392
    },
    "is_free": true,
    "price_min": null, "price_max": null, "currency": "INR",
    "tickets": [],
    "source": { "name": "Instagram", "url": "https://..." },
    "ticket_url": null,
    "image_url": "https://.../thumb.jpg",
    "group_eligible": false,
    "tags": ["activity:open-mic", "audience:solo-friendly"],
    "organiser": { "id": "01j8o...", "name": "Lamakaan" }
  }]
}
```

`tags` are tag ids (`facet:slug`) in vocabulary order (`@turnout/contract/tags`); `organiser` is
null for an event with no host. `tickets` are the source's own, as `{ "name", "price", "sold_out" }`;
`price_min` and `max_price` go by the price for one person (section 1).

No API key, no rate limit beyond basic abuse protection, CORS open. The point is
to be quoted, including by AI assistants. `next_cursor` is null on the last page.

`group_eligible` is always false while go-together is parked. The field stays for app builds that
still read it.

The id of an event that was merged into another answers with that other event, under its own id.

`GET /api/events/{id}` returns one event with `alternate_ticket_urls`, the
full description, and what a newcomer reads before going alone:

```json
{
  "organiser": { "id": "01j8o...", "slug": "board-room-club", "name": "Board Room Club",
                 "instagram": "boardroomclub", "website": null },
  "series": { "id": "01j8s...", "repeats": "Every Saturday, 6 pm" },
  "newcomer": { "note": "Someone at the door pairs you with a table.", "skill_level": "beginner",
                "what_to_bring": null, "typical_size": "small", "languages": ["English", "Telugu"],
                "food": "veg_only", "alcohol": "none", "taking_part": "watch_ok",
                "find_us": "The long table by the yellow lamp." }
}
```

`series` is the active series the date belongs to, or null. The event's own newcomer note and
`find_us` win over its host's; the other newcomer fields are the host's. A host's `find_us` that was
last checked more than 60 days ago, or that is about another place than the event's, is null here.

`GET /api/organisers/{id}` is a host's page as JSON: `id`, `slug`, `name`, `url` (the site's
`/o/{slug}` page), `instagram`, `website`, `newcomer` (as above, without `find_us`), `series` (the active ones,
`[{ "id", "repeats" }]`) and `rating`, the review rollup over all the host's events. A host with no
listed event is a 404, as on the site. Its dates are `GET /api/events?organiser={id}`.

### 10.2 ICS
- `/events.ics` all published events in the next 30 days
- `/feeds/{category}.ics`
- `/feeds/{area}.ics`
- `/e/{slug}.ics` one event, for the "add to calendar" button

Each `VEVENT` carries `UID` (our event id plus domain), `DTSTART`/`DTEND` with
`TZID=Asia/Kolkata`, `SUMMARY`, `LOCATION` (venue name and address),
`GEO` when known, `URL` pointing at our event page, and `DESCRIPTION` ending with
the source link. Text is RFC-escaped and folded; missing or invalid end times
use a two-hour calendar duration. Recurring events use `RRULE` from
`recurrence_rule` rather than a materialised row per occurrence.

### 10.3 `schema.org/Event` JSON-LD
On every event page. Required fields, because Google's events results reject
partial markup: `name`, `startDate` (with offset), `endDate` when known,
`eventStatus`, `eventAttendanceMode` (`OfflineEventAttendanceMode`), `location`
as a `Place` with a nested `PostalAddress` including `addressLocality:
"Hyderabad"`, `addressRegion: "TS"`, `addressCountry: "IN"`, `image`,
`description`, `offers` with `price`, `priceCurrency: "INR"`, `availability` and
`url`, plus `organizer` and `performer` when known. An event with tickets has one
offer per ticket, with its `name` and whether it is sold out.

Validate against the Rich Results test before declaring Phase 2 done. Do not emit
JSON-LD for `held` or `delisted` events. An event that is over has no `offers`.

### 10.4 HTTP tools

Transport: HTTP, no auth. These are thin `GET /tools/{name}` endpoints while a
full MCP SDK transport remains deferred; their names and response contracts are
the MCP-tool surface:

| Tool | Arguments | Returns |
|---|---|---|
| `search_events` | `from`, `to`, `area`, `category`, `free`, `max_price`, `near` (lat/lng/radius), `limit` | Same event shape as 10.1 |
| `get_event` | `id` or `slug` | One full event |
| `whats_on_this_weekend` | `area` optional | Next Friday to Sunday, ranked by our own ordering |
| `list_venues` | `area` optional | Venues with coordinates and upcoming event counts |
| `list_areas` | none | The area enum with human labels and event counts |

Every returned event includes `source.url`. If an assistant repeats our data, we
want the attribution to travel with it.

### 10.5 `llms.txt`
At the root. Names the city and the timezone, states that data is aggregated and
links to sources, documents the JSON endpoint and the MCP URL with one worked
example each, and states the attribution request in one line. Keep it under 60
lines; it is a pointer, not a manual.

### 10.6 WhatsApp Channel digest
Plain text. No markdown, no formatting that WhatsApp will render as literal
asterisks in the wrong place. Constraints: the first three picks must be readable
before WhatsApp truncates with "read more", which in practice means the header
plus first three picks stay under roughly 500 characters.

```
Kya Scene · 12–14 Sep

1. Open Mic at Lamakaan
Fri 7pm · Banjara Hills · Free
Small room, gets full by 7.15. Turn up early.
<link>

2. ...

Full list, filter by your area: <site link>
```

Rules: seven picks, one editor note each, area and price always visible, the
site link once at the end and never in the middle. Never automate the note.

### 10.7 Instagram carousel
Slide 1 is the week's dates and a count. Slides 2 to 8 are one pick each: title,
day and time, area, price. Slide 9 is the call to action. Caption repeats all
seven as text, because Instagram search reads captions and images are invisible
to it. Poster images are used only with attribution, at thumbnail size, and never
regenerated or altered by a model.

## 11. Programmatic page routes (Phase 2)

Event details carry JSON-LD. Listing routes are server-rendered from the
database and enter the sitemap only when their own query has at least one
listing-eligible event; otherwise they return 404. Their marginal cost is close
to zero without creating crawlable empty pages.

```
/                                  next 7 days, all areas
/this-weekend                      Fri–Sun
/today  /tonight
/free                              is_free = 1
/c/{category}                      e.g. /c/comedy
/c/{category}/this-weekend
/in/{area}                         e.g. /in/gachibowli
/in/{area}/this-weekend
/in/{area}/c/{category}            the highest-intent combination
/v/{venue-slug}                    all upcoming at one resolved venue
/o/{organizer-slug}                shareable, the Phase 3 outreach asset
/e/{event-slug}                    event detail
/map                               Phase 2, after distance sort ships
/archive/{yyyy}/week-{ww}          past digest issues, for the long tail
```

Titles follow the pattern real searches use: "Comedy shows in Gachibowli this
weekend", "Free events in Hyderabad today". Do not generate a page that would
have zero events; return 404 or redirect to the parent, because empty pages
attract a thin-content penalty and waste crawl budget. Venue slugs derive from
the normalized venue name and are only added to the sitemap when that venue has
an eligible future event.

## 12. Migrations and testing

- `src/migrate.ts` runs at every start, in one `BEGIN IMMEDIATE` transaction.
  First each module's `migrate` applies the base schema: idempotent DDL
  (`CREATE TABLE/INDEX IF NOT EXISTS`, an `ALTER TABLE ... ADD COLUMN` after a
  `PRAGMA table_info` check, and views and triggers replaced only when their
  SQL changed). Then the numbered steps in `STEPS` run, each once:
  `PRAGMA user_version` counts how many have run and is written in the same
  transaction. A rename, a type change or a data fix is a new step. Forward
  only, with no down steps; a mistake is fixed with a new step. A database at a
  version above the build's is refused. `AGENTS.md` ("Schema changes") has the
  rules for adding one.
- Every source adapter ships with a recorded fixture of a real payload and a
  test asserting the parsed `RawEvent` output. Fixtures are refreshed when a
  parser breaks, and the broken fixture is kept as a regression case.
- Dedupe has a fixture set of known-duplicate clusters drawn from real data,
  including at least one cluster spanning three sources and one near-miss pair
  that must **not** group (same venue and night, two different shows).
- Normalisation has property tests for the date parsing, since Indian event
  listings use `12th Sep`, `12/09`, `Sep 12, 7 PM onwards` and `Friday 7pm` in
  roughly equal measure.

## 13. Social (Turnout, from M2; devices and notices from M3; bans from M4)

The people tables live in `src/social/schema.ts`, migrated last by `src/migrate.ts`. They follow section 1
(ISO UTC `Z` times, lowercase ULID ids where a table has its own id, `CHECK` enums) with one difference: `rate_bucket.window_start` is epoch
seconds. Every table is `STRICT`. Foreign keys are enforced (`openDb` turns `foreign_keys` on). `member` is the tombstone
and holds nothing personal; `member_private` holds everything personal. Erasing a member (`eraseMember`) deletes the
sessions (their devices go by cascade), notices, reel saves, reviews, attendance and `member_private`, then sets `member.state = 'deleted'`
with `deleted_at`. `consent_record` has no cascade: it outlives the member under the tombstone id for a year.

Go-together is parked (`AGENTS.md`, "Parked: go-together"). Its tables (`social_handle`, `start_override`, `plan`,
`ticket_proof`, `show_group`, `group_member`, `message`, `thread_presence`, `downvote`, `met_edge`, `feedback_close`,
`report`) and the `eligible_show` view are no longer created; their description is on the `archive/go-together` tag. A
database made before step 0 keeps them until the baseline step drops them.

`docs/technical/data-map.md` lists every column with its purpose, who sees it and how long it is kept. A test fails when a
column is added to a table here and not there.

| Table | Holds | Kept |
| --- | --- | --- |
| `member` | ULID id, `state` (`active`, `suspended`, `stopped`, `deleted`), `state_reason`, `created_at`, `deleted_at`. Nothing personal. The `CHECK` still allows `banned`, but nothing sets it: a ban erases the account and writes `ban` | Kept as the tombstone |
| `member_private` | `member_id` (primary key), `phone` unique, `first_name`, `gender`, `group_kind_pref`, `photo_key` | Until deletion |
| `auth_session` | Refresh token hash (never the token), expiry, `revoked_at`, `replaced_by`, `replaced_at`, `used_at`, `chain_started_at` | Until expiry or sign-out; revoked or rotated rows 7 days |
| `otp_challenge` | `phone_hash`, purpose (`sign_in`, `delete_account`), `code_hmac`, attempts, expiry, `wamid`, `delivery_state` | 1 day; no code and no raw phone |
| `otp_early_status` | A delivery status that arrived before the send's answer named its `wamid`: status, error code, time | Until the `wamid` is recorded; an unclaimed row 1 day |
| `consent_record` | Notice version, purpose, given and withdrawn times | 1 year after the account ends, under the tombstone id |
| `rate_bucket` | Keyed-hash key, window, count | One window (the `otp:sends` counter: 62 days, for the monthly spend alert) |
| `device` | Member, the session that registered it (`NOT NULL`, deleted with the session), `expo_token` (unique), `platform`, `disabled_at` | Until sign-out, a failed receipt or deletion |
| `notice` | ULID id, member, `kind`, plan and group ids (plain text that no live kind sets), the event id of a guide notice, `detail` (JSON, only for `event_changed`: the start and place before, and whether it is on again), a unique `dedupe_key`, `read_at`, `stale_after`, `push_state`, `claimed_at` | 30 days |
| `push_delivery` | Notice, device, the Expo ticket id, `state`, `error_code`, receipt time | 30 days |
| `operator_action` | Action name, `subject_kind` and id, short detail, time | 1 year |
| `scheduler_lease` | Lease name, holder, expiry, last tick | One row per lease |
| `ticker_step` | Ticker step name, when it last succeeded and last failed, for the health check | One row per step |
| `alert_sent` | Alert key, time | 30 days |
| `ban` | `phone_hash` (primary key, `HMAC-SHA256(BAN_PEPPER, e164)`), `reason` (`report_upheld`, `downvote_stop`, `operator`), time. No user id | Until the operator lifts it |
| `ban_pepper_check` | One row: a keyed fingerprint of `BAN_PEPPER` (never the pepper), written when the app starts so the admin can refuse a different value | One row, overwritten at each start |
| `reel` | ULID id, show, `source` (`instagram`), the post's `shortcode` (unique with source), time, `unpublished_at`. Never a video | Kept; the operator unpublishes, never deletes |
| `reel_save` | Member and reel (primary key), time | Until the member removes it or is deleted |
| `event_save` | Member and event (primary key), time, `reminded_at` (the reminder was written) | Until the member removes it or is deleted |
| `event_told` | One row per event someone plans to go to: the start, time kind and venue members were last told, `is_called_off`, `sent_at`, and `pending` with `pending_since` for a value they were not told yet. No member. In `src/social/eventChanges.ts` | Until the event is over |
| `follow` | Member and exactly one of organiser or series (`CHECK`, a partial unique index on each), time | Until the member unfollows or is deleted |
| `going_alone` | Member and event (primary key), `tell_host` (0 or 1), time. In `src/social/goingAlone.ts` | Until the event ends (the ticker deletes it), the member takes it back, or the member is deleted |
| `outbound_click` | ULID id, event, member (app clicks), `anon_id` (web clicks: a random id from a cookie scoped to `/go`), `channel` (`web`, `app`), `ref_code`, time; index `(event_id, at)` | Kept; deletion sets `member_id` to null |
| `booking_answer` | Member and event (primary key), `is_booked` (0 or 1), time; index on event. In `src/social/activity.ts` | Until the member is deleted; a later answer replaces it |
| `rsvp` | Member and event (primary key), `instagram`, created time, `shared_at` (the member agreed that the host may have their details), `host_id` and `day` (what the agreement covers), `passed_at` (the operator sent them), `left_at` (came off the list after that); index on event. In `src/social/rsvp.ts` | Until the member takes it back or is deleted; a row with `passed_at` stays until deletion; the ticker clears `instagram` when the event starts |
| `attendance` | ULID id, event, member, `method` (`self_report`, `door_code`, `host_marked`), `at`. Unique per event and member. In `src/social/reviews.ts` | Until the member is deleted |
| `review` | ULID id, event, member, `attendance_id`, `rating` 1 to 5, `newcomer_friendly`, `was_welcomed`, `would_return`, `body` (500 characters), `state` (`visible`, `hidden`, `removed`), `host_reply`, `host_replied_at`, created and updated times. Unique per event and member. In `src/social/reviews.ts` | Until the member is deleted |

Rules the schema encodes:

- `member.deleted_at` is set exactly when the state is `deleted` (`CHECK`).
- `member_private.group_kind_pref` is `women_only` only for a `woman` or `non_binary` gender (`CHECK`, the contract's rule).
- A device belongs to a session: deleting the session deletes the device (`ON DELETE CASCADE`, no trigger).
- A challenge's `delivery_state` only moves up (`pending`, `sent`, `delivered`, `read`); `failed` and
  `undeliverable` can follow any of them. The unauthenticated status poll says only `sent` (every other status) or
  `failed` (`failed`, `undeliverable`), so it tells no caller who reads their messages or which numbers have WhatsApp.
- Keys in `rate_bucket` are HMACs (scope plus subject, keyed with `OTP_PEPPER`), so the table holds no phone and no IP.
- `phone_hash` is `HMAC-SHA256(OTP_PEPPER, "phone:" + e164)`.
- A notice is inserted in the same transaction as the change it reports, and `dedupe_key` makes a second insert for the
  same milestone fail instead of repeating.
- A review's `(attendance_id, event_id, member_id)` is a foreign key to the same three columns of `attendance`, so a review
  exists only for a member who went to that very event. The time rules (after the event ends, within
  `tunables.review.windowDays`, 14 days) are pure code in `src/social/model/review.ts`.
- Only `visible` reviews reach a list, a rollup (event, host or series) or a page (`src/catalog/reviews.ts`).
- `ban` has no member column. Erasing a member for deletion never touches it; erasing for a ban writes one row with the
  hash of the number in the `member_private` row it deletes.
