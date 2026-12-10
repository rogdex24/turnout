import type { Database } from "bun:sqlite";
import { HYDERABAD } from "./city.js";
import { GEOCODE_SOURCES, GEOCODE_STATES, PLACED_GEOCODE_STATES } from "./venue.js";

const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");

const SCHEMA_SQL = `
-- One row per city we run. Venues belong to a city, and areas are named within it.
CREATE TABLE IF NOT EXISTS city (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  timezone TEXT NOT NULL,
  min_lat REAL NOT NULL,
  max_lat REAL NOT NULL,
  min_lng REAL NOT NULL,
  max_lng REAL NOT NULL,
  centre_lat REAL NOT NULL,
  centre_lng REAL NOT NULL,
  CHECK (min_lat < max_lat AND min_lng < max_lng),
  CHECK (centre_lat BETWEEN min_lat AND max_lat AND centre_lng BETWEEN min_lng AND max_lng)
) STRICT;

-- The venue owns coordinates. A point exists exactly when the geocode state vouches for one.
CREATE TABLE IF NOT EXISTS venue (
  id TEXT PRIMARY KEY,
  city_id TEXT NOT NULL REFERENCES city(id),
  name TEXT NOT NULL,
  name_key TEXT NOT NULL,
  area TEXT NOT NULL DEFAULT 'other',
  address TEXT,
  lat REAL,
  lng REAL,
  geocode_state TEXT NOT NULL DEFAULT 'pending' CHECK (geocode_state IN (${quoted(GEOCODE_STATES)})),
  geocode_source TEXT CHECK (geocode_source IS NULL OR geocode_source IN (${quoted(GEOCODE_SOURCES)})),
  geocoded_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (city_id, name_key),
  CHECK ((lat IS NULL) = (lng IS NULL)),
  CHECK ((lat IS NOT NULL) = (geocode_state IN (${quoted(PLACED_GEOCODE_STATES)})))
) STRICT;
CREATE INDEX IF NOT EXISTS idx_venue_area ON venue(area);
CREATE INDEX IF NOT EXISTS idx_venue_geocode_state ON venue(geocode_state);

-- One row per occurrence a source published. Dedupe marks one row of each group canonical.
CREATE TABLE IF NOT EXISTS event (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL DEFAULT 'communitie',
  source_event_id TEXT NOT NULL,
  source_slot_id TEXT NOT NULL,
  slug TEXT,
  title TEXT NOT NULL,
  description TEXT,
  starts_at TEXT NOT NULL,
  time_kind TEXT NOT NULL DEFAULT 'timed' CHECK (time_kind IN ('timed', 'date-only')),
  ends_at TEXT,
  venue_id TEXT REFERENCES venue(id),
  venue_name TEXT,
  address TEXT,
  latitude REAL,
  longitude REAL,
  area TEXT NOT NULL DEFAULT 'other',
  categories TEXT NOT NULL DEFAULT '[]',
  category TEXT NOT NULL DEFAULT 'other',
  tags TEXT NOT NULL DEFAULT '[]',
  price_min REAL,
  is_free INTEGER NOT NULL DEFAULT 0 CHECK (is_free IN (0, 1)),
  source_url TEXT NOT NULL,
  image_url TEXT,
  organiser_name TEXT,
  content_hash TEXT NOT NULL,
  dedupe_group_id TEXT,
  is_canonical INTEGER NOT NULL DEFAULT 1 CHECK (is_canonical IN (0, 1)),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN ('active', 'delisted')),
  missed_runs INTEGER NOT NULL DEFAULT 0,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL,
  last_seen_run_id TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (source, source_event_id, source_slot_id),
  CHECK (time_kind = 'timed' OR ends_at IS NULL)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_event_state_starts_at ON event(state, starts_at);
CREATE INDEX IF NOT EXISTS idx_event_area_starts_at ON event(area, starts_at);
CREATE INDEX IF NOT EXISTS idx_event_category_starts_at ON event(category, starts_at);
CREATE INDEX IF NOT EXISTS idx_event_dedupe_group ON event(dedupe_group_id);
-- An event page is looked up by slug, and a slug counts only when one row holds it.
CREATE INDEX IF NOT EXISTS idx_event_slug ON event(slug);
CREATE INDEX IF NOT EXISTS idx_event_venue_id ON event(venue_id);
`;

export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
  db.prepare(
    `INSERT INTO city (id, slug, name, timezone, min_lat, max_lat, min_lng, max_lng, centre_lat, centre_lng)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING`,
  ).run(
    HYDERABAD.id,
    HYDERABAD.slug,
    HYDERABAD.name,
    HYDERABAD.timezone,
    HYDERABAD.box.minLat,
    HYDERABAD.box.maxLat,
    HYDERABAD.box.minLng,
    HYDERABAD.box.maxLng,
    HYDERABAD.centre.lat,
    HYDERABAD.centre.lng,
  );
}
