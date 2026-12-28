import type { Database } from "bun:sqlite";
import { HAS_LIVE_LISTING_SQL } from "../catalog/listability.js";
import { NOT_MUTED } from "../curation/mute.js";
import { replaceIfChanged } from "../utils/db.js";

/**
 * Each event with what its primary listing said and which source said it, under the names the pages read. The event's own
 * columns are the decisions; the rest are the primary listing's claims. Not public on its own: listable_event filters it.
 */
const EVENT_SUMMARY_SQL = `
CREATE VIEW event_summary AS
SELECT e.*,
       s.key AS source,
       l.src_event_id AS source_event_id,
       l.src_slug AS slug,
       l.src_venue_name AS venue_name,
       l.src_address AS address,
       l.src_categories AS categories,
       l.src_tags AS tags
FROM event e
LEFT JOIN listing l ON l.event_id = e.id AND l.is_primary = 1
LEFT JOIN source s ON s.id = l.source_id;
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
 * the notice), or delisted because no site lists it (Saved only). In no list: everything else reads listable_event. A site often drops
 * an event before anyone hears that it is off, so no live listing is needed, but a source that is turned off or a mute hides it.
 */
const GONE_EVENT_SQL = `
CREATE VIEW gone_event AS
SELECT * FROM event_summary AS event
WHERE (state = 'delisted' OR (state = 'cancelled' AND EXISTS (SELECT 1 FROM source s WHERE s.key = event.source AND s.is_enabled = 1)))
  AND venue_id IS NOT NULL
  AND ${NOT_MUTED};
`;

/** Replaced when its definition changed, so a changed definition always applies and an unchanged one is left alone. */
export function migrate(db: Database): void {
  replaceIfChanged(db, "view", "event_summary", EVENT_SUMMARY_SQL);
  replaceIfChanged(db, "view", "listable_event", LISTABLE_EVENT_SQL);
  replaceIfChanged(db, "view", "gone_event", GONE_EVENT_SQL);
}
