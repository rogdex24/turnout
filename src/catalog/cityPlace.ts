import type { Database } from "bun:sqlite";
import {
  PLACE_KINDS,
  PLACE_NAME_MAX,
  PLACE_POINT_SOURCES,
  PLACE_TEXT_MAX,
  type PlaceKind,
  type PlacePointSource,
} from "@turnout/contract/places";
import { ulid } from "../utils/ulid.js";
import { HYDERABAD } from "./city.js";
import { organiserSlug } from "./organiser.js";

const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");
const { minLat, maxLat, minLng, maxLng } = HYDERABAD.box;

/** The part of the object store the site serves to everyone. Nothing about a member is ever kept under it. */
export const PLACE_PHOTO_PREFIX = "places/";

const SCHEMA_SQL = `
-- Somewhere to go alone on any day: a walk, a lake, a museum. The members' word is "Places". It is no event's venue (venue), and
-- place.ts beside this file compares venues. No hours, fees or ratings: we do not know them on the day.
CREATE TABLE IF NOT EXISTS city_place (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE CHECK (slug != '' AND slug NOT GLOB '*[^a-z0-9-]*'),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0 AND length(name) <= ${PLACE_NAME_MAX}),
  kind TEXT NOT NULL CHECK (kind IN (${quoted(PLACE_KINDS)})),
  area TEXT NOT NULL,
  lat REAL NOT NULL CHECK (lat BETWEEN ${minLat} AND ${maxLat}),
  lng REAL NOT NULL CHECK (lng BETWEEN ${minLng} AND ${maxLng}),
  point_source TEXT NOT NULL CHECK (point_source IN (${quoted(PLACE_POINT_SOURCES)})),
  line TEXT CHECK (length(trim(line)) > 0 AND length(line) <= ${PLACE_TEXT_MAX}),
  -- What a person on their own can do there.
  alone TEXT CHECK (length(trim(alone)) > 0 AND length(alone) <= ${PLACE_TEXT_MAX}),
  heads_up TEXT CHECK (length(trim(heads_up)) > 0 AND length(heads_up) <= ${PLACE_TEXT_MAX}),
  official_url TEXT CHECK (official_url LIKE 'https://%'),
  wikidata_id TEXT UNIQUE CHECK (wikidata_id GLOB 'Q[0-9]*'),
  -- The IST day the operator last checked the facts.
  checked_at TEXT CHECK (checked_at GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  photo_key TEXT CHECK (photo_key GLOB '${PLACE_PHOTO_PREFIX}?*'),
  photo_width INTEGER CHECK (photo_width > 0),
  photo_height INTEGER CHECK (photo_height > 0),
  photo_author TEXT CHECK (length(trim(photo_author)) > 0),
  photo_licence TEXT CHECK (length(trim(photo_licence)) > 0),
  photo_licence_url TEXT CHECK (photo_licence_url LIKE 'https://%'),
  photo_source_url TEXT CHECK (photo_source_url LIKE 'https://%'),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'published')),
  published_at TEXT,
  -- When the operator last saved or published it. The import leaves such a row alone.
  edited_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  -- A photo is never without its credit.
  CHECK ((photo_key IS NULL) + (photo_width IS NULL) + (photo_height IS NULL) + (photo_author IS NULL) + (photo_licence IS NULL)
    + (photo_licence_url IS NULL) + (photo_source_url IS NULL) IN (0, 7)),
  CHECK ((state = 'published') = (published_at IS NOT NULL)),
  CHECK (state = 'draft' OR (line IS NOT NULL AND alone IS NOT NULL AND checked_at IS NOT NULL AND photo_key IS NOT NULL))
) STRICT;
`;

export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
}

export interface PlacePhotoRow {
  key: string;
  width: number;
  height: number;
  author: string;
  licence: string;
  licenceUrl: string;
  sourceUrl: string;
}

/** What a place says about itself. */
export interface PlaceFacts {
  name: string;
  kind: PlaceKind;
  area: string;
  lat: number;
  lng: number;
  pointSource: PlacePointSource;
  line: string | null;
  alone: string | null;
  headsUp: string | null;
  officialUrl: string | null;
}

export interface PlaceRow extends PlaceFacts {
  id: string;
  slug: string;
  wikidataId: string | null;
  checkedAt: string | null;
  photo: PlacePhotoRow | null;
  state: "draft" | "published";
  editedAt: string | null;
}

/** What the table's CHECK makes sure of on a published row. */
export type PublishedPlace = PlaceRow & { line: string; alone: string; checkedAt: string; photo: PlacePhotoRow };

const SELECT = `SELECT id, slug, name, kind, area, lat, lng, point_source AS pointSource, line, alone, heads_up AS headsUp,
  official_url AS officialUrl, wikidata_id AS wikidataId, checked_at AS checkedAt, state, edited_at AS editedAt,
  CASE WHEN photo_key IS NOT NULL THEN json_object('key', photo_key, 'width', photo_width, 'height', photo_height, 'author', photo_author,
    'licence', photo_licence, 'licenceUrl', photo_licence_url, 'sourceUrl', photo_source_url) END AS photo
  FROM city_place`;

type Stored = Omit<PlaceRow, "photo"> & { photo: string | null };
const read = (row: Stored): PlaceRow => ({ ...row, photo: row.photo === null ? null : (JSON.parse(row.photo) as PlacePhotoRow) });

function one(db: Database, where: string, value: string): PlaceRow | null {
  const row = db.query(`${SELECT} WHERE ${where}`).get(value) as Stored | null;
  return row && read(row);
}

/** Every place by name, drafts too. For the operator. */
export const allPlaces = (db: Database): PlaceRow[] => (db.query(`${SELECT} ORDER BY name COLLATE NOCASE, id`).all() as Stored[]).map(read);

export const placeById = (db: Database, id: string): PlaceRow | null => one(db, "id = ?", id);

export const publishedPlaces = (db: Database): PublishedPlace[] =>
  (db.query(`${SELECT} WHERE state = 'published' ORDER BY slug`).all() as Stored[]).map((row) => read(row) as PublishedPlace);

export const publishedPlace = (db: Database, slug: string): PublishedPlace | null =>
  one(db, "state = 'published' AND slug = ?", slug) as PublishedPlace | null;

/** The row a place of the import file is already in: the same Wikidata item, or the same name when only one of the two has an item. */
export function importedPlace(db: Database, name: string, wikidataId: string | null): PlaceRow | null {
  const known = wikidataId === null ? null : one(db, "wikidata_id = ?", wikidataId);
  if (known) return known;
  const named = one(db, "slug = ?", organiserSlug(name));
  return named && (wikidataId === null || named.wikidataId === null) ? named : null;
}

/** A new draft. Its address never changes, because people share it. Null when the name gives none. */
export function createPlace(db: Database, facts: PlaceFacts, wikidataId: string | null, nowIso: string): string | null {
  const base = organiserSlug(facts.name);
  if (!base) return null;
  let slug = base;
  for (let n = 2; db.query("SELECT 1 FROM city_place WHERE slug = ?").get(slug) !== null; n++) slug = `${base}-${n}`;
  const id = ulid(new Date(nowIso));
  db.query(
    `INSERT INTO city_place (id, slug, name, kind, area, lat, lng, point_source, wikidata_id, created_at, updated_at)
     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)`,
  ).run(id, slug, facts.name, facts.kind, facts.area, facts.lat, facts.lng, facts.pointSource, wikidataId, nowIso);
  savePlace(db, id, facts, nowIso);
  return id;
}

export function savePlace(db: Database, id: string, facts: PlaceFacts, nowIso: string): void {
  db.query(
    `UPDATE city_place SET name = ?, kind = ?, area = ?, lat = ?, lng = ?, point_source = ?, line = ?, alone = ?, heads_up = ?,
       official_url = ?, updated_at = ? WHERE id = ?`,
  ).run(
    facts.name,
    facts.kind,
    facts.area,
    facts.lat,
    facts.lng,
    facts.pointSource,
    facts.line,
    facts.alone,
    facts.headsUp,
    facts.officialUrl,
    nowIso,
    id,
  );
}

/** The operator's hand on a place: the day they checked it, and that the import leaves it alone from now on. */
export function markPlaceEdited(db: Database, id: string, checkedAt: string | null, nowIso: string): void {
  db.query("UPDATE city_place SET checked_at = ?, edited_at = ? WHERE id = ?").run(checkedAt, nowIso, id);
}

export function setPlacePhoto(db: Database, id: string, photo: PlacePhotoRow, nowIso: string): void {
  db.query(
    `UPDATE city_place SET photo_key = ?, photo_width = ?, photo_height = ?, photo_author = ?, photo_licence = ?, photo_licence_url = ?,
       photo_source_url = ?, updated_at = ? WHERE id = ?`,
  ).run(photo.key, photo.width, photo.height, photo.author, photo.licence, photo.licenceUrl, photo.sourceUrl, nowIso, id);
}

/** Publishes a place or takes it back to a draft. Both are the operator's, so the import leaves it alone afterwards. */
export function setPlaceState(db: Database, id: string, state: PlaceRow["state"], nowIso: string): void {
  db.query("UPDATE city_place SET state = ?1, published_at = ?2, edited_at = ?3, updated_at = ?3 WHERE id = ?4").run(
    state,
    state === "published" ? nowIso : null,
    nowIso,
    id,
  );
}

export const deletePlace = (db: Database, id: string): void => void db.query("DELETE FROM city_place WHERE id = ?").run(id);
