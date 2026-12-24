import type { Database } from "bun:sqlite";
import { haversineKm } from "../utils/geo.js";
import { ulid } from "../utils/ulid.js";
import { AREA_CENTRES, nearestArea } from "./area.js";
import { HYDERABAD } from "./city.js";

export function normalizeVenueKey(name: string): string {
  return name
    .toLowerCase()
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

/**
 * Whether a normalised venue key is a stand-in rather than a place. Sources
 * publish these before a venue is confirmed, and an event whose venue is a
 * placeholder cannot be filtered by area or shown on a venue page.
 *
 * resolveVenueId attaches no venue to one, so listable_event (venue_id IS NOT NULL) hides it. hasRealVenue
 * in listability.ts is the same rule for dedupe ranking.
 */
export function isPlaceholderVenueName(nameKey: string): boolean {
  return (
    nameKey === "tbd" ||
    nameKey === "tba" ||
    nameKey === "venue tbd" ||
    nameKey === "venue tba" ||
    nameKey.includes("to be announced") ||
    nameKey.includes("to be decided")
  );
}

export const GEOCODE_STATES = ["pending", "resolved", "approximate", "failed", "manual"] as const;
export type GeocodeState = (typeof GEOCODE_STATES)[number];

export const GEOCODE_SOURCES = ["source", "nominatim", "google", "area", "manual"] as const;
export type GeocodeSource = (typeof GEOCODE_SOURCES)[number];

/** A point outside the city's box is bad source data. */
export const HYDERABAD_BOX = HYDERABAD.box;
const CITY_CENTRE_PLACEHOLDER = HYDERABAD.centre;
const PLACEHOLDER_RADIUS_KM = 0.05;

export function inHyderabad(lat: number, lng: number): boolean {
  return lat >= HYDERABAD_BOX.minLat && lat <= HYDERABAD_BOX.maxLat && lng >= HYDERABAD_BOX.minLng && lng <= HYDERABAD_BOX.maxLng;
}

/** Whether a point is real: inside the box and not the city-centre placeholder. Anything else counts as missing. */
export function isUsablePoint(lat: number | null | undefined, lng: number | null | undefined): lat is number {
  if (lat == null || lng == null || !Number.isFinite(lat) || !Number.isFinite(lng)) return false;
  if (!inHyderabad(lat, lng)) return false;
  return haversineKm(lat, lng, CITY_CENTRE_PLACEHOLDER.lat, CITY_CENTRE_PLACEHOLDER.lng) > PLACEHOLDER_RADIUS_KM;
}

/** The geocode states whose point may be shown and used: it was resolved, approximated from the area, or set by hand. */
export const PLACED_GEOCODE_STATES = ["resolved", "approximate", "manual"] as const;

/** A venue is placed when it has a usable point and a state that vouches for it. Anything else counts as missing. */
export function isPlacedVenue(venue: { lat: number | null; lng: number | null; state: string | null }): boolean {
  return isUsablePoint(venue.lat, venue.lng) && (PLACED_GEOCODE_STATES as readonly (string | null)[]).includes(venue.state);
}

export interface VenuePlacement {
  lat: number | null;
  lng: number | null;
  state: GeocodeState;
  source: GeocodeSource | null;
}

/**
 * Where a venue should sit, given what it holds now and what a source offered.
 * Never called for a manual venue. A real point beats an area centre; an area
 * centre beats nothing; a failed venue stays failed until a point turns up.
 */
export function placeVenue(
  current: VenuePlacement | null,
  offered: { lat: number | null | undefined; lng: number | null | undefined },
  area: string,
): VenuePlacement {
  if (current && current.state !== "approximate" && isUsablePoint(current.lat, current.lng)) {
    return { ...current, state: "resolved", source: current.source ?? "source" };
  }
  if (isUsablePoint(offered.lat, offered.lng)) {
    return { lat: offered.lat, lng: offered.lng!, state: "resolved", source: "source" };
  }
  if (current?.state === "approximate" && isUsablePoint(current.lat, current.lng)) return current;
  const centre = area in AREA_CENTRES ? AREA_CENTRES[area as keyof typeof AREA_CENTRES] : null;
  if (centre && isUsablePoint(centre.lat, centre.lng)) {
    return { lat: centre.lat, lng: centre.lng, state: "approximate", source: "area" };
  }
  return { lat: null, lng: null, state: current?.state === "failed" ? "failed" : "pending", source: null };
}

/**
 * The one writer of a venue's coordinates for automation (the geocode job).
 * Returns false and writes nothing when the venue is manual, the state is not
 * one we define, or the point is not usable. The CHECKs on venue in schema.ts
 * reject bad values from any other writer.
 */
export function writeVenueLocation(
  db: Database,
  venueId: string,
  placement: VenuePlacement,
  nowIso: string = new Date().toISOString(),
  { manual = false }: { manual?: boolean } = {},
): boolean {
  if (!GEOCODE_STATES.includes(placement.state)) return false;
  if (placement.source != null && !GEOCODE_SOURCES.includes(placement.source)) return false;
  const hasPoint = placement.lat != null && placement.lng != null;
  if (hasPoint !== (placement.state === "resolved" || placement.state === "approximate" || placement.state === "manual")) return false;
  if (hasPoint && !isUsablePoint(placement.lat, placement.lng)) return false;
  const row = db.prepare("SELECT geocode_state FROM venue WHERE id = ?").get(venueId) as { geocode_state: string } | null;
  if (!row || (row.geocode_state === "manual" && !manual)) return false;
  db.prepare("UPDATE venue SET lat = ?, lng = ?, geocode_state = ?, geocode_source = ?, geocoded_at = ?, updated_at = ? WHERE id = ?").run(
    placement.lat,
    placement.lng,
    placement.state,
    placement.source,
    nowIso,
    nowIso,
    venueId,
  );
  return true;
}

export interface VenueResolveInput {
  name: string | null | undefined;
  address?: string | null;
  area?: string | null;
  latitude?: number | null;
  longitude?: number | null;
  nowIso?: string;
}

interface VenueRow extends VenuePlacement {
  id: string;
  address: string | null;
  area: string;
  geocodedAt: string | null;
}

const VENUE_PLACEMENT_SELECT = `SELECT id, lat, lng, address, area, geocode_state AS state,
  geocode_source AS source, geocoded_at AS geocodedAt FROM venue`;

/** A venue with a real point and no known area takes the nearest area within AREA_SNAP_KM. */
function areaFor(area: string, placement: VenuePlacement): string {
  if (area !== "other" || placement.state !== "resolved" || placement.lat == null || placement.lng == null) return area;
  return nearestArea(placement.lat, placement.lng);
}

/**
 * Resolve venue_name_raw → venue.id. Creates venue rows. A point a source sends
 * is copied onto the venue only when it is usable (see isUsablePoint); a venue
 * with none but a known area sits at its area centre, flagged approximate.
 * Manual venues keep their point. No paid geocode.
 */
export function resolveVenueId(db: Database, input: VenueResolveInput): string | null {
  const raw = input.name?.trim() ?? "";
  if (!raw) return null;
  const key = normalizeVenueKey(raw);
  if (!key || isPlaceholderVenueName(key)) return null;

  const nowIso = input.nowIso ?? new Date().toISOString();
  // shortcut: every venue is in Hyderabad until a second city has a source that says which city it is in.
  const cityId = HYDERABAD.id;
  const existing = db.prepare(`${VENUE_PLACEMENT_SELECT} WHERE city_id = ? AND name_key = ?`).get(cityId, key) as
    | VenueRow
    | null
    | undefined;

  if (existing) {
    const address = existing.address ?? input.address ?? null;
    const baseArea = existing.area !== "other" ? existing.area : (input.area ?? "other");
    if (existing.state === "manual") {
      db.prepare("UPDATE venue SET address = ?, area = ?, updated_at = ? WHERE id = ?").run(
        address,
        areaFor(baseArea, existing),
        nowIso,
        existing.id,
      );
      return existing.id;
    }
    const placement = placeVenue(existing, { lat: input.latitude, lng: input.longitude }, baseArea);
    const changed = placement.lat !== existing.lat || placement.lng !== existing.lng || placement.state !== existing.state;
    db.prepare(
      `UPDATE venue SET lat = ?, lng = ?, address = ?, area = ?, geocode_state = ?, geocode_source = ?,
         geocoded_at = ?, updated_at = ? WHERE id = ?`,
    ).run(
      placement.lat,
      placement.lng,
      address,
      areaFor(baseArea, placement),
      placement.state,
      placement.source,
      changed ? nowIso : existing.geocodedAt,
      nowIso,
      existing.id,
    );
    return existing.id;
  }

  const id = ulid(new Date(nowIso));
  const area = input.area ?? "other";
  const placement = placeVenue(null, { lat: input.latitude, lng: input.longitude }, area);
  db.prepare(
    `INSERT INTO venue (
      id, city_id, name, name_key, area, address, lat, lng, geocode_state, geocode_source, geocoded_at, created_at, updated_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    cityId,
    raw,
    key,
    areaFor(area, placement),
    input.address ?? null,
    placement.lat,
    placement.lng,
    placement.state,
    placement.source,
    placement.source ? nowIso : null,
    nowIso,
    nowIso,
  );
  return id;
}

/**
 * Starts a venue over from the address an event was corrected to, so its area and point follow. A venue placed by hand, or one that
 * other events use too, keeps what it has: venues are told apart by name alone, and theirs may be the right one.
 */
export function correctVenueAddress(
  db: Database,
  venueId: string,
  corrected: { eventId: string; address: string; area: string },
  nowIso: string,
): void {
  const placement = placeVenue(null, { lat: null, lng: null }, corrected.area);
  db.query(
    `UPDATE venue SET address = ?1, area = ?2, lat = ?3, lng = ?4, geocode_state = ?5, geocode_source = ?6, geocoded_at = ?7, updated_at = ?8
     WHERE id = ?9 AND geocode_state <> 'manual' AND NOT EXISTS (
       SELECT 1 FROM listing l WHERE l.venue_id = venue.id AND l.event_id IS NOT ?10)`,
  ).run(
    corrected.address,
    corrected.area,
    placement.lat,
    placement.lng,
    placement.state,
    placement.source,
    placement.source ? nowIso : null,
    nowIso,
    venueId,
    corrected.eventId,
  );
}

/** The area a venue holds, so an event can take it when its own text named none. */
export function venueArea(db: Database, venueId: string | null): string | null {
  if (!venueId) return null;
  const row = db.prepare("SELECT area FROM venue WHERE id = ?").get(venueId) as { area: string } | null;
  return row?.area ?? null;
}
