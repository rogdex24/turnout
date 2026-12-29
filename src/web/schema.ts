import type { Database } from "bun:sqlite";
import { HAS_LIVE_LISTING_SQL } from "../catalog/listability.js";
import { NOT_MUTED } from "../curation/mute.js";
import { replaceIfChanged } from "../utils/db.js";

/** An event with what one of its listings (`listing`, a condition on `l`) said, under the names the pages read. */
const summary = (listing: string, source: string, venueName: string) => `SELECT e.*,
       ${source} AS source,
       COALESCE((SELECT o.key FROM listing b JOIN source o ON o.id = b.source_id WHERE b.event_id = e.id AND b.src_url = e.booking_url
                 ORDER BY b.is_primary DESC LIMIT 1), ${source}) AS link_source,
       l.src_event_id AS source_event_id,
       l.src_slug AS slug,
       ${venueName} AS venue_name,
       l.src_address AS address,
       l.src_categories AS categories,
       l.src_tags AS tags
FROM event e
LEFT JOIN listing l ON ${listing}
LEFT JOIN source s ON s.id = l.source_id`;

/**
 * Each event with what its primary listing said and which source said it. The event's own columns are the decisions; the rest are the
 * primary listing's claims. link_source is the site booking_url opens, which sells the event and gave its picture: not always the
 * primary's. Not public on its own: listable_event filters it.
 */
const EVENT_SUMMARY_SQL = `
CREATE VIEW event_summary AS
${summary("l.event_id = e.id AND l.is_primary = 1", "s.key", "l.src_venue_name")};
`;

/**
 * The one rule for what the public may see: an active event with a venue, a live listing from an enabled source, and not muted.
 * Every page, feed and tool reads listable_event instead of restating this, so a change here reaches all of them.
 *
 * NOT_MUTED qualifies its columns with `event.`, which resolves because the view selects from event_summary as event.
 */
const LISTABLE_EVENT_SQL = `
CREATE VIEW listable_event AS
SELECT * FROM event_summary AS event
WHERE state = 'active'
  AND venue_id IS NOT NULL
  AND ${HAS_LIVE_LISTING_SQL}
  AND ${NOT_MUTED};
`;

/**
 * What a member who had plans may still see of an event that is not listed any more: called off by the operator (its own page, Saved and
 * the notice), or delisted because no site lists it (Saved only). In no list: everything else reads listable_event. Someone may be on
 * their way to an event that is called off, so nothing hides that. A mute hides a delisted one, by its latest listing, since it has no
 * primary. One that dedupe merged into another is not gone: the plans for it move to that event (social/eventChanges.ts).
 */
const GONE_EVENT_SQL = `
CREATE VIEW gone_event AS
SELECT * FROM (${summary(
  "l.id = (SELECT id FROM listing WHERE event_id = e.id ORDER BY is_primary DESC, last_seen_at DESC, id LIMIT 1)",
  // A called-off event has no listing once its own shows a later date, and then no site to credit.
  "COALESCE(s.key, '')",
  "COALESCE(l.src_venue_name, (SELECT v.name FROM venue v WHERE v.id = e.venue_id))",
)}) AS event
WHERE state = 'cancelled' OR (state = 'delisted' AND merged_into IS NULL AND venue_id IS NOT NULL AND ${NOT_MUTED});
`;

/** Replaced when its definition changed, so a changed definition always applies and an unchanged one is left alone. */
export function migrate(db: Database): void {
  replaceIfChanged(db, "view", "event_summary", EVENT_SUMMARY_SQL);
  replaceIfChanged(db, "view", "listable_event", LISTABLE_EVENT_SQL);
  replaceIfChanged(db, "view", "gone_event", GONE_EVENT_SQL);
}
