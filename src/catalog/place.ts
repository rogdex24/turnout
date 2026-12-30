import type { Database } from "bun:sqlite";
import { haversineKm } from "../utils/geo.js";
import { VENUE_NAME_THRESHOLD, venueSimilarity } from "./dedupe.js";

/** A venue row. `lat` and `lng` only when the point is exact. */
export interface Place {
  id: string | null;
  name: string | null;
  area: string | null;
  lat: number | null;
  lng: number | null;
}

export function readPlace(db: Database, id: string | null): Place {
  const row = db
    .query("SELECT id, name, area, lat, lng, geocode_state IN ('resolved', 'manual') AS exact FROM venue WHERE id = ?")
    .get(id) as (Place & { exact: number }) | null;
  if (row === null) return { id, name: null, area: null, lat: null, lng: null };
  return row.exact === 1 ? row : { ...row, lat: null, lng: null };
}

const SAME_BUILDING_KM = 0.1;
const OTHER_PLACE_KM = 1;

/**
 * Whether two venues are one place. A source that spells a name another way makes a new venue row, so two ids can be one place. Two
 * exact points decide when they are close or far apart. Otherwise the names do, and two branches of one name in different areas are
 * two places.
 */
export function samePlace(a: Place, b: Place): boolean {
  if (a.id === b.id) return true;
  if (a.lat !== null && a.lng !== null && b.lat !== null && b.lng !== null) {
    const km = haversineKm(a.lat, a.lng, b.lat, b.lng);
    if (km <= SAME_BUILDING_KM) return true;
    if (km > OTHER_PLACE_KM) return false;
  }
  const known = (area: string | null) => (area === "other" ? null : area);
  if (known(a.area) !== null && known(b.area) !== null && a.area !== b.area) return false;
  return venueSimilarity(a.name, b.name) >= VENUE_NAME_THRESHOLD;
}

/**
 * Whether a line on how to find the host ("the long table by the yellow lamp") written for one venue is right at the other. Stricter than
 * `samePlace`: two cafes in one building are one trip, but not one door, so the names have to agree too.
 */
export function sameDoor(a: Place, b: Place): boolean {
  return a.id === b.id || (samePlace(a, b) && venueSimilarity(a.name, b.name) >= VENUE_NAME_THRESHOLD);
}
