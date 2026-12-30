import type { Database } from "bun:sqlite";
import {
  ALCOHOLS,
  type Alcohol,
  FIND_US_MAX,
  FOODS,
  type Food,
  SKILL_LEVELS,
  type SkillLevel,
  TAKING_PARTS,
  type TakingPart,
  TYPICAL_SIZES,
  type TypicalSize,
} from "@turnout/contract/events";
import { DAY_MS } from "../utils/time.js";
import { ulid } from "../utils/ulid.js";
import { normalizeVenueKey } from "./venue.js";

// The vocabularies live in the contract, so the app reads the same values the operator sets.
export { SKILL_LEVELS, type SkillLevel, TYPICAL_SIZES, type TypicalSize };
export const SKILL_LEVEL_LABELS: Record<SkillLevel, string> = {
  none_needed: "No experience needed",
  beginner: "Beginner friendly",
  mixed: "Mixed levels",
  experienced: "Some experience expected",
};

export const TYPICAL_SIZE_LABELS: Record<TypicalSize, string> = {
  small: "Small, under 15 people",
  medium: "Medium, 15 to 40 people",
  large: "Large, over 40 people",
};

/** A landmark moves, so a host's "how to find us" line is shown for this long after the operator last checked it. */
const FIND_US_FRESH_DAYS = 60;
/** A line checked before this instant is not shown to members. */
export const findUsFreshSince = (now: Date): string => new Date(now.getTime() - FIND_US_FRESH_DAYS * DAY_MS).toISOString();

export const SERIES_STATES = ["active", "paused", "ended"] as const;

const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");

const SCHEMA_SQL = `
-- The host. Sync creates a row from the name a source gives (name and slug only) and never updates one, so every other column is
-- the operator's. The newcomer fields are what a member reads before going alone.
CREATE TABLE IF NOT EXISTS organiser (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  slug TEXT NOT NULL UNIQUE CHECK (slug != '' AND slug NOT GLOB '*[^a-z0-9-]*'),
  instagram TEXT,
  website TEXT,
  is_partner INTEGER NOT NULL DEFAULT 0 CHECK (is_partner IN (0, 1)),
  newcomer_note TEXT,
  skill_level TEXT CHECK (skill_level IS NULL OR skill_level IN (${quoted(SKILL_LEVELS)})),
  what_to_bring TEXT,
  typical_size TEXT CHECK (typical_size IS NULL OR typical_size IN (${quoted(TYPICAL_SIZES)})),
  languages TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(languages) AND json_type(languages) = 'array'),
  food TEXT CHECK (food IS NULL OR food IN (${quoted(FOODS)})),
  alcohol TEXT CHECK (alcohol IS NULL OR alcohol IN (${quoted(ALCOHOLS)})),
  taking_part TEXT CHECK (taking_part IS NULL OR taking_part IN (${quoted(TAKING_PARTS)})),
  -- One public line on how to find the host at the door, when the operator last knew it to be right, and the venue it is about.
  find_us TEXT CHECK (find_us IS NULL OR length(find_us) BETWEEN 1 AND ${FIND_US_MAX}),
  find_us_checked_at TEXT CHECK ((find_us_checked_at IS NULL) = (find_us IS NULL)),
  find_us_venue_id TEXT REFERENCES venue(id) CHECK ((find_us_venue_id IS NULL) = (find_us IS NULL)),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
) STRICT;

-- How the operator reaches a host. Private: no public page, feed or API reads it. Erasable on its own.
CREATE TABLE IF NOT EXISTS organiser_contact (
  id TEXT PRIMARY KEY,
  organiser_id TEXT NOT NULL REFERENCES organiser(id) ON DELETE CASCADE,
  contact_name TEXT,
  phone TEXT,
  email TEXT,
  created_at TEXT NOT NULL,
  CHECK (phone IS NOT NULL OR email IS NOT NULL)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_organiser_contact_organiser ON organiser_contact(organiser_id);

-- A recurring event ("every Saturday, 4 pm"). Its dates are event rows with series_id set. UNIQUE (id, organiser_id) is the
-- parent key of event's composite foreign key, so an event's series always belongs to the event's organiser.
CREATE TABLE IF NOT EXISTS series (
  id TEXT PRIMARY KEY,
  organiser_id TEXT NOT NULL REFERENCES organiser(id),
  title TEXT NOT NULL,
  rule_text TEXT,
  default_venue_id TEXT REFERENCES venue(id),
  state TEXT NOT NULL DEFAULT 'active' CHECK (state IN (${quoted(SERIES_STATES)})),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (id, organiser_id)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_series_organiser ON series(organiser_id);
`;

/** Runs from the catalog migrate. The event columns that point here are in schema.ts. */
export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
}

/** "The Board Room Club!" becomes "the-board-room-club". Empty for a name with no Latin letters or digits. */
export function organiserSlug(name: string): string {
  return normalizeVenueKey(name).replace(/ /g, "-");
}

/**
 * The organiser for a host name a source gave, created with only its name and slug when new. An existing row is never changed,
 * so whatever the operator set survives every sync. Null when the name gives no slug.
 */
export function resolveOrganiserId(db: Database, name: string | null | undefined, nowIso: string): string | null {
  const trimmed = name?.trim();
  if (!trimmed) return null;
  const slug = organiserSlug(trimmed);
  if (!slug) return null;
  // The exact name first: a host the operator renamed keeps its old slug, and names that differ only outside Latin letters share one.
  const known = db
    .query("SELECT id FROM organiser WHERE slug = ?1 OR name = ?2 ORDER BY name = ?2 DESC, slug = ?1 DESC LIMIT 1")
    .get(slug, trimmed) as {
    id: string;
  } | null;
  if (known !== null) return known.id;
  const id = ulid(new Date(nowIso));
  db.query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4)").run(id, trimmed, slug, nowIso);
  return id;
}

/** The operator's fields on an organiser. Undefined leaves a field as it is; null clears it. */
export interface OrganiserFields {
  name?: string;
  instagram?: string | null;
  website?: string | null;
  isPartner?: boolean;
  newcomerNote?: string | null;
  skillLevel?: SkillLevel | null;
  whatToBring?: string | null;
  typicalSize?: TypicalSize | null;
  languages?: string[];
  food?: Food | null;
  alcohol?: Alcohol | null;
  takingPart?: TakingPart | null;
  /** The line and the venue it is about, which are only ever written together. */
  findUs?: { line: string; venueId: string } | null;
}

const COLUMNS: Record<Exclude<keyof OrganiserFields, "findUs">, string> = {
  name: "name",
  instagram: "instagram",
  website: "website",
  isPartner: "is_partner",
  newcomerNote: "newcomer_note",
  skillLevel: "skill_level",
  whatToBring: "what_to_bring",
  typicalSize: "typical_size",
  languages: "languages",
  food: "food",
  alcohol: "alcohol",
  takingPart: "taking_part",
};

const toColumn = (key: keyof typeof COLUMNS, value: unknown): string | number | null =>
  key === "isPartner" ? (value ? 1 : 0) : key === "languages" ? JSON.stringify(value) : (value as string | null);

/** An operator creates a host by hand. The slug is fixed from then on, because sync finds a host by it. Null when the slug is taken. */
export function createOrganiser(db: Database, slug: string, fields: OrganiserFields & { name: string }, nowIso: string): string | null {
  const id = ulid(new Date(nowIso));
  const inserted = db
    .query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?4) ON CONFLICT(slug) DO NOTHING")
    .run(id, fields.name, slug, nowIso);
  if (inserted.changes === 0) return null;
  updateOrganiser(db, id, fields, nowIso);
  return id;
}

/**
 * False when there is no such organiser. A new `findUs` line or place counts as checked now. The same ones sent again do not: the form sends
 * every field, so saving another one must not vouch for it.
 */
export function updateOrganiser(db: Database, id: string, fields: OrganiserFields, nowIso: string): boolean {
  const keys = (Object.keys(COLUMNS) as (keyof typeof COLUMNS)[]).filter((key) => fields[key] !== undefined);
  const sets = keys.map((key) => `${COLUMNS[key]} = ?`);
  const values = keys.map((key) => toColumn(key, fields[key]));
  if (fields.findUs !== undefined) {
    // Every right side reads the row as it was before the update.
    sets.push(
      "find_us = ?",
      "find_us_venue_id = ?",
      "find_us_checked_at = CASE WHEN find_us IS ? AND find_us_venue_id IS ? THEN find_us_checked_at ELSE ? END",
    );
    const said = fields.findUs === null ? [null, null] : [fields.findUs.line, fields.findUs.venueId];
    values.push(...said, ...said, fields.findUs === null ? null : nowIso);
  }
  return db.query(`UPDATE organiser SET ${[...sets, "updated_at = ?"].join(", ")} WHERE id = ?`).run(...values, nowIso, id).changes > 0;
}

/** The host says that the `findUs` line is still right. False when there is no such organiser or no line. */
export function confirmFindUs(db: Database, id: string, nowIso: string): boolean {
  return (
    db.query("UPDATE organiser SET find_us_checked_at = ?1, updated_at = ?1 WHERE id = ?2 AND find_us IS NOT NULL").run(nowIso, id)
      .changes > 0
  );
}

/** The event's own line, which wins over its host's. Null clears it. */
export function setEventFindUs(db: Database, eventId: string, findUs: string | null, nowIso: string): void {
  db.query("UPDATE event SET find_us = ?, updated_at = ? WHERE id = ?").run(findUs, nowIso, eventId);
}

/** Null when the organiser or the default venue does not exist. */
export function createSeries(
  db: Database,
  input: { organiserId: string; title: string; ruleText: string | null; defaultVenueId: string | null },
  nowIso: string,
): string | null {
  const known = db.query("SELECT 1 FROM organiser WHERE id = ?").get(input.organiserId) !== null;
  const venueKnown = input.defaultVenueId === null || db.query("SELECT 1 FROM venue WHERE id = ?").get(input.defaultVenueId) !== null;
  if (!known || !venueKnown) return null;
  const id = ulid(new Date(nowIso));
  db.query(
    "INSERT INTO series (id, organiser_id, title, rule_text, default_venue_id, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)",
  ).run(id, input.organiserId, input.title, input.ruleText, input.defaultVenueId, nowIso);
  return id;
}

export function setSeriesState(db: Database, id: string, state: (typeof SERIES_STATES)[number], nowIso: string): boolean {
  return db.query("UPDATE series SET state = ?, updated_at = ? WHERE id = ?").run(state, nowIso, id).changes > 0;
}

export type AttachResult = { ok: true } | { ok: false; error: "no_event" | "no_organiser" | "no_series" };

/**
 * The operator attaches an event to a host, and optionally to one of that host's series, and sets its own newcomer note and
 * `findUs` line (left as it is when undefined). A series decides the organiser. Sync never moves an event's organiser once set, so this choice stands.
 * shortcut: clearing the organiser (null) lets the next sync map it from the source again; add a "no host" mark if that bites.
 */
export function attachEvent(
  db: Database,
  eventId: string,
  input: { organiserId: string | null; seriesId: string | null; newcomerNote: string | null; findUs?: string | null },
  nowIso: string,
): AttachResult {
  if (db.query("SELECT 1 FROM event WHERE id = ?").get(eventId) === null) return { ok: false, error: "no_event" };
  let organiserId = input.organiserId;
  if (input.seriesId !== null) {
    const series = db.query("SELECT organiser_id FROM series WHERE id = ?").get(input.seriesId) as { organiser_id: string } | null;
    if (series === null || (organiserId !== null && organiserId !== series.organiser_id)) return { ok: false, error: "no_series" };
    organiserId = series.organiser_id;
  } else if (organiserId !== null && db.query("SELECT 1 FROM organiser WHERE id = ?").get(organiserId) === null) {
    return { ok: false, error: "no_organiser" };
  }
  db.query("UPDATE event SET organiser_id = ?, series_id = ?, newcomer_note = ?, updated_at = ? WHERE id = ?").run(
    organiserId,
    input.seriesId,
    input.newcomerNote,
    nowIso,
    eventId,
  );
  if (input.findUs !== undefined) setEventFindUs(db, eventId, input.findUs, nowIso);
  return { ok: true };
}
