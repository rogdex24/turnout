import type { Database } from "bun:sqlite";
import { HAS_LIVE_LISTING_SQL, hasRealVenue } from "../catalog/listability.js";
import { RULE_MATCHES_EVENT } from "../curation/mute.js";

/**
 * Why an event is not in `listable_event`, one string per failed condition.
 *
 * `listable_event` (web/schema.ts) stays the only definition of "public". Admin never imports web, so this shares the
 * live-listing rule from catalog and reuses the mute SQL from curation, over the same `event_summary` view.
 * test/adminReasons.test.ts proves the two agree for every reason and fails when the view changes without this file.
 */
const FLAGS_SQL = `
  SELECT state, venue_id, venue_name, ${HAS_LIVE_LISTING_SQL} AS live
  FROM event_summary AS event WHERE id = ?`;

const MUTED_BY_SQL = `
  SELECT r.field, r.value FROM event_summary AS event, mute_rule r
  WHERE event.id = ? AND ${RULE_MATCHES_EVENT}
  ORDER BY r.field, r.value`;

interface Flags {
  state: string;
  venue_id: string | null;
  venue_name: string | null;
  live: number;
}

export function hiddenReasons(db: Database, eventId: string): string[] {
  const flags = db.prepare(FLAGS_SQL).get(eventId) as Flags | null;
  if (!flags) return [];

  const reasons: string[] = [];
  if (flags.state !== "active") reasons.push(flags.state === "cancelled" ? "called off by the operator" : flags.state);
  // Sync attaches a venue to every real name, so a missing venue is a blank or a placeholder name.
  if (!flags.venue_id) reasons.push(flags.venue_name?.trim() && !hasRealVenue(flags.venue_name) ? "placeholder venue" : "no venue");
  if (!flags.live) reasons.push("no live listing from an enabled source");
  for (const rule of db.prepare(MUTED_BY_SQL).all(eventId) as { field: string; value: string }[]) {
    reasons.push(`muted by ${rule.field}=${rule.value}`);
  }
  return reasons;
}

/** SQL fragment: true when the event is in the public view. Needs `event` in scope. */
export const IS_LISTED_SQL = "EXISTS (SELECT 1 FROM listable_event l WHERE l.id = event.id)";
