import type { Database } from "bun:sqlite";
import { ulid } from "../utils/ulid.js";

/** A run still marked 'running' after this long was killed, not still working. */
export const ABANDONED_RUN_HOURS = 6;

export const SOURCE_KINDS = ["api", "scrape", "host_submitted", "manual"] as const;
export const TERMS_STATES = ["allowed", "partner", "restricted"] as const;

/**
 * The sources seeded into a fresh file, so each one's terms are decided on purpose. An adapter whose key is missing here gets a
 * row on its first run (`disabledSources` in sync.ts). test/listing.test.ts checks every registry adapter is listed.
 */
export const SEEDED_SOURCES: readonly { key: string; kind: (typeof SOURCE_KINDS)[number]; terms: (typeof TERMS_STATES)[number] }[] = [
  { key: "communitie", kind: "api", terms: "allowed" },
  { key: "district", kind: "scrape", terms: "allowed" },
  { key: "allevents", kind: "scrape", terms: "allowed" },
  { key: "luma", kind: "api", terms: "allowed" },
  { key: "meraevents", kind: "api", terms: "allowed" },
  // Its terms forbid this use, so it stays disabled until there is a partner agreement. The parser and its fixture test stay.
  { key: "bookmyshow", kind: "api", terms: "restricted" },
  { key: "growezy", kind: "api", terms: "allowed" },
  // The venue's own programme. Its robots.txt and llms.txt welcome programs.
  { key: "lamakaan", kind: "api", terms: "allowed" },
  { key: "agent:grok", kind: "scrape", terms: "allowed" },
  // Events the operator adds by hand in the admin, for hosts no site lists. It has no adapter, so no sync fetches or delists it.
  { key: "manual", kind: "manual", terms: "allowed" },
];

const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");

const SCHEMA_SQL = `
-- Where listings come from. A restricted source cannot be enabled.
CREATE TABLE IF NOT EXISTS source (
  id TEXT PRIMARY KEY,
  key TEXT NOT NULL UNIQUE,
  kind TEXT NOT NULL CHECK (kind IN (${quoted(SOURCE_KINDS)})),
  terms_state TEXT NOT NULL CHECK (terms_state IN (${quoted(TERMS_STATES)})),
  is_enabled INTEGER NOT NULL CHECK (is_enabled IN (0, 1)),
  CHECK (terms_state != 'restricted' OR is_enabled = 0)
) STRICT;

CREATE TABLE IF NOT EXISTS sync_run (
  id TEXT PRIMARY KEY,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  state TEXT NOT NULL DEFAULT 'running' CHECK (state IN ('running', 'success', 'failed', 'abandoned')),
  listings_fetched INTEGER NOT NULL DEFAULT 0,
  listings_created INTEGER NOT NULL DEFAULT 0,
  listings_updated INTEGER NOT NULL DEFAULT 0,
  listings_delisted INTEGER NOT NULL DEFAULT 0,
  error TEXT
) STRICT;

-- One row per source per run. sync_run's totals cannot say which source went quiet, which is what a degraded scraper looks
-- like. Only an 'ok' outcome may delist. 'skipped' is a disabled source that was asked for.
CREATE TABLE IF NOT EXISTS sync_run_source (
  sync_run_id TEXT NOT NULL REFERENCES sync_run(id),
  source TEXT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('ok', 'unhealthy', 'failed', 'skipped')),
  items_fetched INTEGER NOT NULL DEFAULT 0,
  occurrences INTEGER NOT NULL DEFAULT 0,
  missing_venue INTEGER NOT NULL DEFAULT 0,
  error TEXT,
  PRIMARY KEY (sync_run_id, source)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_sync_run_source_health ON sync_run_source(source, outcome);

-- Cold, for debugging and replay only. One row per changed record body. A record can explode into several listings, so this is
-- keyed by the source's record id, not by listing.
CREATE TABLE IF NOT EXISTS raw_payload (
  id TEXT PRIMARY KEY,
  sync_run_id TEXT NOT NULL REFERENCES sync_run(id),
  source TEXT NOT NULL,
  source_event_id TEXT NOT NULL,
  fetched_at TEXT NOT NULL,
  body TEXT NOT NULL,
  content_hash TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS idx_raw_payload_identity ON raw_payload(source, source_event_id, fetched_at);
CREATE INDEX IF NOT EXISTS idx_raw_payload_fetched_at ON raw_payload(fetched_at);

-- What one source said about one occurrence. The src_ columns are the source's claims; venue_id, category and area are our
-- decisions at ingest. event_id is the dedupe decision: null until the run's dedupe links it. One listing per event is the
-- primary, whose claims the event shows.
CREATE TABLE IF NOT EXISTS listing (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES source(id),
  src_event_id TEXT NOT NULL,
  src_slot_id TEXT NOT NULL,
  event_id TEXT REFERENCES event(id),
  is_primary INTEGER NOT NULL DEFAULT 0 CHECK (is_primary IN (0, 1)),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'delisted')),
  src_slug TEXT,
  src_title TEXT NOT NULL,
  src_description TEXT,
  src_starts_at TEXT NOT NULL,
  src_time_kind TEXT NOT NULL CHECK (src_time_kind IN ('timed', 'date-only')),
  src_ends_at TEXT,
  src_venue_name TEXT,
  src_address TEXT,
  src_lat REAL,
  src_lng REAL,
  src_categories TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(src_categories)),
  src_tags TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(src_tags)),
  src_price_min REAL,
  src_is_free INTEGER NOT NULL CHECK (src_is_free IN (0, 1)),
  src_tickets TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(src_tickets)),
  src_url TEXT NOT NULL,
  src_image_url TEXT,
  src_organiser TEXT,
  venue_id TEXT REFERENCES venue(id),
  category TEXT NOT NULL,
  area TEXT NOT NULL,
  content_hash TEXT NOT NULL,
  missed_runs INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_seen_run_id TEXT NOT NULL REFERENCES sync_run(id),
  updated_at TEXT NOT NULL,
  UNIQUE (source_id, src_event_id, src_slot_id),
  CHECK (is_primary = 0 OR event_id IS NOT NULL),
  CHECK (src_time_kind = 'timed' OR src_ends_at IS NULL)
) STRICT;
-- One primary listing per event.
CREATE UNIQUE INDEX IF NOT EXISTS idx_listing_one_primary ON listing(event_id) WHERE is_primary = 1;
CREATE INDEX IF NOT EXISTS idx_listing_event ON listing(event_id);
CREATE INDEX IF NOT EXISTS idx_listing_source_state ON listing(source_id, state);
-- An event page is looked up by slug, which several dates of one show can share.
CREATE INDEX IF NOT EXISTS idx_listing_slug ON listing(src_slug);

-- A host's post that a person reads before anything of it is public (posts.ts). The caption is kept as pasted. What we read out of it
-- is worked out each time and never stored, and neither is a picture. The row is its own record of the decision.
CREATE TABLE IF NOT EXISTS post (
  id TEXT PRIMARY KEY,
  url TEXT NOT NULL UNIQUE,
  host TEXT NOT NULL,
  caption TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'waiting' CHECK (state IN ('waiting', 'approved', 'rejected')),
  decided_at TEXT,
  created_at TEXT NOT NULL,
  CHECK ((state = 'waiting') = (decided_at IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS idx_post_state ON post(state, decided_at);

-- The events a person made from a post: one post can announce several dates.
CREATE TABLE IF NOT EXISTS post_event (
  post_id TEXT NOT NULL REFERENCES post(id),
  event_id TEXT NOT NULL UNIQUE REFERENCES event(id),
  PRIMARY KEY (post_id, event_id)
) STRICT;

-- What a host added when they sent a post from the website. The post row holds their words. The code is the address of their private page.
CREATE TABLE IF NOT EXISTS post_sent (
  post_id TEXT PRIMARY KEY REFERENCES post(id),
  code TEXT NOT NULL UNIQUE,
  find_us TEXT,
  comes_alone TEXT
) STRICT;

-- The Instagram accounts whose posts we read (instagram.ts). last_read_at is the last read that worked. last_failure is why the
-- newest try did not, in our own words, and null once one works. Removing an account deletes its row and leaves its posts.
CREATE TABLE IF NOT EXISTS instagram_account (
  name TEXT PRIMARY KEY CHECK (name <> '' AND name = lower(name)),
  added_at TEXT NOT NULL,
  last_read_at TEXT,
  last_failure TEXT
) STRICT;

-- The advertisers whose ads name Hyderabad (ads.ts), by the id of their page. words is the start of one ad, so a person can tell what they
-- do. rejected_at is when a person said that they are not for us: the row stays, to keep their ads out.
CREATE TABLE IF NOT EXISTS ad_host (
  page_id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  instagram TEXT CHECK (instagram <> '' AND instagram = lower(instagram)),
  ad_url TEXT NOT NULL,
  words TEXT NOT NULL,
  found_at TEXT NOT NULL,
  rejected_at TEXT
) STRICT;

-- The searches of the Ad Library: when each last worked, and why its newest try did not, null once one works.
CREATE TABLE IF NOT EXISTS ad_search (
  query TEXT PRIMARY KEY,
  last_worked_at TEXT,
  last_failure TEXT
) STRICT;
`;

export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
  const seed = db.prepare("INSERT INTO source (id, key, kind, terms_state, is_enabled) VALUES (?, ?, ?, ?, ?) ON CONFLICT(key) DO NOTHING");
  // A row that exists is left alone, so an operator's later change to it survives every start.
  for (const { key, kind, terms } of SEEDED_SOURCES) seed.run(ulid(), key, kind, terms, terms === "restricted" ? 0 : 1);
}
