import type { Database } from "bun:sqlite";
import { FIND_US_MAX } from "@turnout/contract/events";
import { hasColumn } from "../utils/db.js";
import { HYDERABAD } from "./city.js";
import { migrate as migrateOrganiser } from "./organiser.js";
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

-- The one row everything points at: the real occurrence people go to. Listings (ingestion/schema.ts) are what sources said
-- about it; dedupe links them here and the primary listing's claims fill these columns. Category and area are decided at ingest.
CREATE TABLE IF NOT EXISTS event (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  starts_at TEXT NOT NULL,
  time_kind TEXT NOT NULL CHECK (time_kind IN ('timed', 'date-only')),
  ends_at TEXT,
  venue_id TEXT REFERENCES venue(id),
  category TEXT NOT NULL,
  area TEXT NOT NULL,
  price_min REAL,
  is_free INTEGER NOT NULL CHECK (is_free IN (0, 1)),
  -- The primary listing's tickets, or another live listing's when it has none. price_min and is_free are worked out from them when there are any (catalog/price.ts).
  tickets TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(tickets)),
  booking_url TEXT,
  image_url TEXT,
  origin TEXT NOT NULL CHECK (origin IN ('source', 'organiser', 'operator', 'member')),
  state TEXT NOT NULL CHECK (state IN ('pending_review', 'active', 'delisted', 'cancelled')),
  -- The host and the recurring event (organiser.ts). Sync sets organiser_id once, when it is null; the operator sets the rest.
  organiser_id TEXT REFERENCES organiser(id),
  series_id TEXT,
  -- Overrides the organiser's newcomer_note for this date.
  newcomer_note TEXT,
  -- Overrides the organiser's find_us for this date. Sync clears it when the event moves to another place.
  find_us TEXT CHECK (find_us IS NULL OR length(find_us) BETWEEN 1 AND ${FIND_US_MAX}),
  -- The event dedupe took this one's listings into, set while it is delisted for that reason. Never points at another merged event.
  merged_into TEXT REFERENCES event(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- A source that gives only a day gives no time to end at either.
  CHECK (time_kind = 'timed' OR ends_at IS NULL),
  -- A series belongs to one host, so an event in a series has that host. The CHECK covers the case the key cannot: a null organiser.
  CHECK (series_id IS NULL OR organiser_id IS NOT NULL),
  FOREIGN KEY (series_id, organiser_id) REFERENCES series(id, organiser_id)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_event_active_starts_at ON event(starts_at, id) WHERE state = 'active';
CREATE INDEX IF NOT EXISTS idx_event_active_category ON event(category, starts_at, id) WHERE state = 'active';
CREATE INDEX IF NOT EXISTS idx_event_active_area ON event(area, starts_at, id) WHERE state = 'active';
-- The page of a called-off event asks for it by id or slug, and so does every address that is not there.
CREATE INDEX IF NOT EXISTS idx_event_cancelled ON event(id) WHERE state = 'cancelled';
CREATE INDEX IF NOT EXISTS idx_event_venue_id ON event(venue_id);
CREATE INDEX IF NOT EXISTS idx_event_active_organiser ON event(organiser_id, starts_at, id) WHERE state = 'active';
-- Of any state: a rating counts the reviews of events that were delisted or merged too (reviews.ts).
CREATE INDEX IF NOT EXISTS idx_event_organiser ON event(organiser_id);
CREATE INDEX IF NOT EXISTS idx_event_series ON event(series_id);
CREATE INDEX IF NOT EXISTS idx_event_active_series ON event(series_id, starts_at, id) WHERE state = 'active';
`;

export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
  // Here and not a numbered step: the gone_event view reads it, and later steps rename tables, which checks every view.
  if (!hasColumn(db, "event", "merged_into")) db.exec("ALTER TABLE event ADD COLUMN merged_into TEXT REFERENCES event(id)");
  migrateOrganiser(db);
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
