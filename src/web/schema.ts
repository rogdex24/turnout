import type { Database } from "bun:sqlite";
import { REAL_VENUE_SQL } from "../catalog/listability.js";
import { NOT_MUTED } from "../curation/mute.js";
import { replaceIfChanged } from "../utils/db.js";

/**
 * The one rule for what the public may see: active, canonical, a real venue,
 * and not muted. Every page, feed and tool reads listable_event instead of
 * restating this, so a change here reaches all of them.
 *
 * NOT_MUTED qualifies its columns with `event.`, which resolves because the
 * view selects from event.
 */
const LISTABLE_EVENT_SQL = `
CREATE VIEW listable_event AS
SELECT * FROM event
WHERE status = 'active'
  AND is_canonical = 1
  AND ${REAL_VENUE_SQL}
  AND ${NOT_MUTED};
`;

/** Replaced when its definition changed, so a changed definition always applies and an unchanged one is left alone. */
export function migrate(db: Database): void {
  replaceIfChanged(db, "view", "listable_event", LISTABLE_EVENT_SQL);
}
