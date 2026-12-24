import type { Database } from "bun:sqlite";
import { createHash, randomBytes } from "node:crypto";
import { type LocationRequest, roundCoordinate } from "@turnout/contract/app/location";
import {
  SEARCH_PLACES,
  type SearchLog,
  type SearchPlace,
  type StatsRequest,
  VIEW_KINDS,
  VIEW_SOURCES,
  type ViewKind,
  type ViewSource,
} from "@turnout/contract/app/stats";
import { scrubTyped } from "@turnout/contract/scrub";
import { nearestArea } from "../catalog/area.js";
import { inHyderabad } from "../catalog/venue.js";
import { istCalendarDate, startOfHourIst } from "../utils/time.js";
import { DEFAULT_TUNABLES, type Tunables } from "./model/tunables.js";

/** Our own accounts, by member id (`STATS_EXCLUDED_MEMBERS`, comma separated): what they do is in no number a host is shown. */
export const excludedMembers = (env: Record<string, string | undefined>): string[] =>
  (env.STATS_EXCLUDED_MEMBERS ?? "")
    .split(",")
    .map((id) => id.trim())
    .filter(Boolean);

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(", ");

const STATS_SQL = `
-- Who looked at what, for everyone, with nobody named. One row per IST day, thing, viewer and where they came from. People are
-- COUNT(DISTINCT viewer) within a day, opens are SUM(n). viewer is a hash made with that day's view_salt, so once the salt is
-- deleted nobody can tell who it was.
-- shortcut: every row is kept, roll up by day at about 5 million rows.
CREATE TABLE IF NOT EXISTS view_log (
  day TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN (${list(VIEW_KINDS)})),
  -- An event, organiser or reel id, by kind.
  target_id TEXT NOT NULL,
  viewer TEXT NOT NULL,
  source TEXT NOT NULL CHECK (source IN (${list(VIEW_SOURCES)})),
  -- The area of the member's last location, or 'outside'. NULL when we hold none, and always for the site.
  viewer_area TEXT,
  n INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY (day, kind, target_id, viewer, source)
) STRICT, WITHOUT ROWID;
-- The admin reads one event or host over a range of days.
CREATE INDEX IF NOT EXISTS idx_view_log_target ON view_log(kind, target_id, day);

-- The random value behind today's viewer codes. Deleted once the day is over.
CREATE TABLE IF NOT EXISTS view_salt (
  day TEXT PRIMARY KEY,
  salt TEXT NOT NULL
) STRICT;

-- What people typed in search, with no member on the row. The client sends the same id again as the person types on.
CREATE TABLE IF NOT EXISTS search_log (
  id TEXT PRIMARY KEY,
  -- The hour only (IST). The exact time would match a line of the request log.
  at TEXT NOT NULL,
  text TEXT NOT NULL,
  -- Exact matches only: closest matches count as 0.
  results INTEGER NOT NULL,
  place TEXT NOT NULL CHECK (place IN (${list(SEARCH_PLACES)})),
  searcher_area TEXT,
  opened_event_id TEXT
) STRICT;
CREATE INDEX IF NOT EXISTS idx_search_log_at ON search_log(at);

-- Where a member's phone last was, rounded to about 100 m. One row per member: a new one replaces it.
CREATE TABLE IF NOT EXISTS member_location (
  member_id TEXT PRIMARY KEY REFERENCES member(id) ON DELETE CASCADE,
  lat REAL NOT NULL,
  lng REAL NOT NULL,
  accuracy_m REAL,
  area TEXT NOT NULL,
  at TEXT NOT NULL
) STRICT;
`;

/** Creates the counting tables. Runs after the social base: `member_location` points at `member`. */
export function migrate(db: Database): void {
  db.exec(STATS_SQL);
}

/** Deletes the salts of days gone by, which is what makes their viewer codes meaningless. Returns how many went. */
export function deletePastSalts(db: Database, now: Date): number {
  return db.query("DELETE FROM view_salt WHERE day < ?").run(istCalendarDate(now)).changes;
}

/** The code one person has for one day: `who` hashed with the day's salt. The first call of a day makes the salt and deletes the older ones. */
function viewerCode(db: Database, who: string, now: Date): string {
  const day = istCalendarDate(now);
  let row = db.query("SELECT salt FROM view_salt WHERE day = ?").get(day) as { salt: string } | null;
  if (row === null) {
    row = { salt: randomBytes(32).toString("base64url") };
    db.query("INSERT INTO view_salt (day, salt) VALUES (?, ?)").run(day, row.salt);
    deletePastSalts(db, now);
  }
  return createHash("sha256").update(`${row.salt}${who}`).digest("hex").slice(0, 32);
}

/** A host has a page while one of its events is listed (`loadPublicOrganiser` in web). */
const HOST = "organiser WHERE id = ?3 AND EXISTS (SELECT 1 FROM listable_event WHERE organiser_id = organiser.id)";

/** Where a target of each kind is found (?3 is its id). Nobody can have opened an event, a link or a reel we do not show. */
const TARGET: Readonly<Record<ViewKind, string>> = {
  event: "listable_event WHERE id = ?3",
  host: HOST,
  host_website: `${HOST} AND website IS NOT NULL`,
  host_instagram: `${HOST} AND instagram IS NOT NULL`,
  reel_seen: "reel WHERE id = ?3 AND unpublished_at IS NULL",
  reel_watched: "reel WHERE id = ?3 AND unpublished_at IS NULL",
};

/**
 * Adds one view, or one more open to a view already there. A target we do not show adds nothing, and neither does a viewer who has
 * `maxOpens` of this kind and target for the day.
 */
function addView(
  db: Database,
  view: { kind: ViewKind; id: string; source: ViewSource },
  viewer: string,
  area: string | null,
  now: Date,
  maxOpens: number | null,
): void {
  // The target comes from ViewKind, our own closed set.
  db.query(
    `INSERT INTO view_log (day, kind, target_id, viewer, source, viewer_area)
     SELECT ?1, ?2, id, ?4, ?5, ?6 FROM ${TARGET[view.kind]}
       AND (?7 IS NULL OR ?7 > (SELECT COALESCE(SUM(n), 0) FROM view_log WHERE day = ?1 AND kind = ?2 AND target_id = ?3 AND viewer = ?4))
     ON CONFLICT (day, kind, target_id, viewer, source)
     DO UPDATE SET n = n + 1, viewer_area = COALESCE(excluded.viewer_area, viewer_area)`,
  ).run(istCalendarDate(now), view.kind, view.id, viewer, view.source, area, maxOpens);
}

/**
 * Writes one search, or the newer version of it: the text, the results and the opened event take the newest value, `at` stays the
 * hour of the first. A version without an opened event never clears one, and an event that does not exist is left out.
 */
export function recordSearch(db: Database, search: SearchLog, place: SearchPlace, area: string | null, now: Date): void {
  db.query(
    `INSERT INTO search_log (id, at, text, results, place, searcher_area, opened_event_id)
     VALUES (?, ?, ?, ?, ?, ?, (SELECT id FROM event WHERE id = ?))
     ON CONFLICT (id) DO UPDATE SET text = excluded.text, results = excluded.results,
       opened_event_id = COALESCE(excluded.opened_event_id, opened_event_id)`,
  ).run(search.id, startOfHourIst(now), scrubTyped(search.text), search.results, place, area, search.openedEventId);
}

/** A batch from the app, in one transaction. The member decides the viewer code and the area, and is on no row. */
export function recordMemberStats(
  db: Database,
  memberId: string,
  { views, searches }: Omit<StatsRequest, "id">,
  now: Date,
  t: Pick<Tunables, "memberOpensPerTargetDay"> = DEFAULT_TUNABLES,
): void {
  if (views.length === 0 && searches.length === 0) return;
  db.transaction(() => {
    const at = db.query("SELECT area FROM member_location WHERE member_id = ?").get(memberId) as { area: string } | null;
    const area = at?.area ?? null;
    if (views.length > 0) {
      const viewer = viewerCode(db, `m:${memberId}`, now);
      for (const view of views) addView(db, view, viewer, area, now, t.memberOpensPerTargetDay);
    }
    for (const search of searches) recordSearch(db, search, "app", area, now);
  }).immediate();
}

/** A page of the site that was served. The visitor's address and browser go into the day's code and nowhere else. */
export function recordSiteView(
  db: Database,
  kind: "event" | "host",
  id: string,
  visitor: { ip: string; userAgent: string },
  now: Date,
): void {
  db.transaction(() => {
    const viewer = viewerCode(db, `w:${visitor.ip}|${visitor.userAgent}`, now);
    // The route counts by address already, and one address and browser can be many people.
    addView(db, { kind, id, source: "site" }, viewer, null, now, null);
  }).immediate();
}

/** Replaces the member's last location, rounded whatever the phone sent. Returns the area it is in: `outside` when it is not Hyderabad. */
export function setLocation(db: Database, memberId: string, location: LocationRequest, now: Date): string {
  const lat = roundCoordinate(location.lat);
  const lng = roundCoordinate(location.lng);
  const area = inHyderabad(lat, lng) ? nearestArea(lat, lng) : "outside";
  db.query("INSERT OR REPLACE INTO member_location (member_id, lat, lng, accuracy_m, area, at) VALUES (?, ?, ?, ?, ?, ?)").run(
    memberId,
    lat,
    lng,
    location.accuracyM,
    area,
    now.toISOString(),
  );
  return area;
}

/** The member turned location off, or their account is being erased. */
export function forgetLocation(db: Database, memberId: string): void {
  db.query("DELETE FROM member_location WHERE member_id = ?").run(memberId);
}
