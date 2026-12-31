import type { Database } from "bun:sqlite";
import { istCalendarDate, startOfDayIst } from "../utils/time.js";
import { isPlaceholderVenueName, normalizeVenueKey } from "./venue.js";

/** Catalog facts shared by primary selection, the public view, sync and admin reasons. */

/** Whether a source's venue name names a place: exactly the names sync attaches a venue row to (resolveVenueId). */
export function hasRealVenue(name: string | null): boolean {
  const key = normalizeVenueKey(name ?? "");
  return key !== "" && !isPlaceholderVenueName(key);
}

/** A listing that counts: active and from an enabled source. Needs `l` for the listing and `s` for its source in scope. */
export const LIVE_LISTING_SQL = "l.state = 'active' AND s.is_enabled = 1";

/** True when `event` has a live listing. Needs `event` in scope. An event without one is delisted at the next sync. */
export const HAS_LIVE_LISTING_SQL = `EXISTS (
    SELECT 1 FROM listing l JOIN source s ON s.id = l.source_id
    WHERE l.event_id = event.id AND ${LIVE_LISTING_SQL})`;

/**
 * The one rule for an event still to come from a moment on. A date-only event is stored at midnight in India and stays in until its day
 * ends. `event` is the name before the columns, with its dot, and `at` and `day` are what holds `toComeBinds`. Past events stay listed,
 * so the first bound matters: SQLite cannot look the OR up in an index, and without it a query reads every event since launch.
 */
export const toComeSql = (event = "", at = "?1", day = "?2"): string =>
  `(${event}starts_at >= MIN(${at}, ${day}) AND (${event}starts_at >= ${at} OR (${event}time_kind = 'date-only' AND ${event}starts_at >= ${day})))`;

/** `at` and `day` of `toComeSql`: the moment, and the start of its day in India. */
export const toComeBinds = (from: Date): [string, string] => [from.toISOString(), startOfDayIst(istCalendarDate(from))];

/**
 * The event that dedupe merged this one into, or null. The app keeps an event's id for weeks, links to it are shared, and the plans for
 * it move there too. The other one is never merged itself (`ingestion/sync.ts`), so one look is enough.
 */
export function mergedInto(db: Database, eventId: string): string | null {
  const row = db.query("SELECT merged_into AS id FROM event WHERE id = ? AND state = 'delisted'").get(eventId) as {
    id: string | null;
  } | null;
  return row?.id ?? null;
}

/** The source key of an event the operator adds by hand. */
export const MANUAL_SOURCE = "manual";

const SOURCE_TIERS = [
  // A venue's own programme knows its times, titles and links better than any site that lists them.
  ["lamakaan"],
  // Townscript shut down in December 2026; its rows stay until they pass, so it keeps its tier.
  ["communitie", "luma", "meraevents", "townscript"],
  ["district", "allevents", "bookmyshow", "growezy"],
];

export function sourceTrustTier(source: string): number {
  const tier = SOURCE_TIERS.findIndex((sources) => sources.includes(source));
  return tier === -1 ? SOURCE_TIERS.length : tier;
}
