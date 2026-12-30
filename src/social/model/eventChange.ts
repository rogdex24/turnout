import { VENUE_NAME_THRESHOLD, venueSimilarity } from "../../catalog/dedupe.js";
import { haversineKm } from "../../utils/geo.js";
import { DAY_MS, istCalendarDate } from "../../utils/time.js";
import type { Tunables } from "./tunables.js";

/** A start as an event has it. A date-only event is stored at IST midnight of its day. */
export interface Start {
  startsAt: string;
  timeKind: "timed" | "date-only";
}

/** A venue row. `lat` and `lng` only when the point is exact. */
export interface Place {
  id: string | null;
  name: string | null;
  area: string | null;
  lat: number | null;
  lng: number | null;
}

/**
 * Whether two starts are the same to someone who plans to go: less than `smallMoveMinutes` apart, or on the same day when one of the
 * two has no time.
 */
export function sameStart(a: Start, b: Start, t: Pick<Tunables, "eventChange">): boolean {
  if (a.timeKind === "date-only" || b.timeKind === "date-only") {
    return istCalendarDate(new Date(a.startsAt)) === istCalendarDate(new Date(b.startsAt));
  }
  return Math.abs(Date.parse(a.startsAt) - Date.parse(b.startsAt)) < t.eventChange.smallMoveMinutes * 60_000;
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

/** Until when someone can still be on their way to this start: the start itself, or the end of the day when only the day is known. */
export const aheadUntil = (start: Start): number => Date.parse(start.startsAt) + (start.timeKind === "date-only" ? DAY_MS : 0);
