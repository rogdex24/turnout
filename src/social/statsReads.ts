import type { Database } from "bun:sqlite";
import { addDaysToDate, endOfDayIst, startOfDayIst } from "../utils/time.js";

/** The numbers for us and for hosts, read by the admin. Everything is counted for the IST days `from` to `to`, both included. */

export interface DayRange {
  from: string;
  to: string;
}

/** How many hosts and events the top lists hold. */
const TOP = 25;
const TOP_SEARCHES = 50;
const LATEST_SEARCHES = 100;
/**
 * An area with fewer visits than this has no number on a host's page. A visit is one person on one day, so one person on ten days
 * is ten: it does not hide a regular. Areas are for the operator and are never read out to a host.
 */
const SMALL_AREA = 10;
/** Stands for no area: the website, and members we hold no location for. */
const UNKNOWN_AREA = "unknown";

interface Counted {
  key: string;
  people: number;
  times: number;
}

/**
 * The one place people are counted. `rows` gives a day, a person, how many times and a key. One person counts once a day under
 * each key, `times` counts every open or tap, and several days are the sum of each day's people. Most people first.
 */
function countPeople(db: Database, rows: string, ...bound: string[]): Counted[] {
  return db
    .query(
      `SELECT key, SUM(people) AS people, SUM(times) AS times
       FROM (SELECT key, COUNT(DISTINCT person) AS people, SUM(n) AS times FROM (${rows}) WHERE key IS NOT NULL GROUP BY key, day)
       GROUP BY key ORDER BY people DESC, times DESC, key`,
    )
    .all(...bound) as Counted[];
}

const NOBODY = { people: 0, times: 0 };
const byKey = (rows: Counted[]): Map<string, Counted> => new Map(rows.map((row) => [row.key, row]));
/** The total of rows keyed by day. Any other key would count someone who is under two keys twice. */
const total = (days: Counted[]): { people: number; times: number } => ({
  people: days.reduce((all, day) => all + day.people, 0),
  times: days.reduce((all, day) => all + day.times, 0),
});

/** Views as rows for `countPeople`. Binds ?1 and ?2, the first and last day. */
const viewRows = (key: string, where: string): string =>
  `SELECT v.day, v.viewer AS person, v.n, ${key} AS key FROM view_log v WHERE v.day BETWEEN ?1 AND ?2 AND (${where})`;

/** The IST day of a booking tap. */
const TAP_DAY = "date(c.at, '+330 minutes')";

/**
 * Booking taps as rows for `countPeople`. Binds ?1 and ?2, the first and last instant. An erased member's taps have nobody on them
 * any more: together they count as one person a day, so people are never overstated.
 */
const tapRows = (key: string, where = "1"): string =>
  `SELECT ${TAP_DAY} AS day, COALESCE(c.member_id, c.anon_id, 'erased') AS person, 1 AS n, ${key} AS key
   FROM outbound_click c WHERE c.at BETWEEN ?1 AND ?2 AND (${where})`;

/** `SELECT key, COUNT(*) AS n ... GROUP BY key` as a map. */
const tally = (db: Database, sql: string, ...bound: string[]): Map<string, number> =>
  new Map((db.query(sql).all(...bound) as { key: string; n: number }[]).map((row) => [row.key, row.n]));
const sum = (counts: Map<string, number>): number => [...counts.values()].reduce((total, n) => total + n, 0);

const instants = ({ from, to }: DayRange): [string, string] => [startOfDayIst(from), endOfDayIst(to)];
const VIEWER_AREA = `COALESCE(v.viewer_area, '${UNKNOWN_AREA}')`;
const hostOf = (eventId: string): string => `(SELECT organiser_id FROM event WHERE id = ${eventId})`;

interface EventLine {
  id: string;
  title: string;
  startsAt: string;
  hostName: string | null;
}

const eventLine = (db: Database, id: string): EventLine =>
  db
    .query(
      `SELECT e.id, e.title, e.starts_at AS startsAt, o.name AS hostName
       FROM event e LEFT JOIN organiser o ON o.id = e.organiser_id WHERE e.id = ?`,
    )
    // Invariant: every id counted here was checked against `event` when it was written, and events are never deleted.
    .get(id) as EventLine;

/** Leaves out our own accounts, for a statement that binds their ids as a JSON list. Views and taps need none: theirs are not written. */
const notOurs = (member: string, ids: string): string => `${member} NOT IN (SELECT value FROM json_each(${ids}))`;

/**
 * Everything over a range: totals, one line per day, the hosts and events most people looked at, and where those people are.
 * shortcut: every view in the range is read once per list, about 2 s for 90 days of 6,000 views each. Roll up by day before then.
 */
export function overview(db: Database, range: DayRange, excluded: readonly string[]) {
  // The + keeps SQLite off the index that starts with `kind`: that one would read every day there is, the primary key only the range.
  const views = (key: string) => countPeople(db, viewRows(key, "+v.kind = 'event'"), range.from, range.to);
  const taps = (key: string) => countPeople(db, tapRows(key), ...instants(range));
  const saves = (key: string) =>
    tally(
      db,
      `SELECT ${key} AS key, COUNT(*) AS n FROM event_save s
       WHERE s.created_at BETWEEN ?1 AND ?2 AND ${notOurs("s.member_id", "?3")} GROUP BY key`,
      ...instants(range),
      JSON.stringify(excluded),
    );

  const viewDays = views("v.day");
  const tapDays = taps(TAP_DAY);
  const viewsByDay = byKey(viewDays);
  const tapsByDay = byKey(tapDays);
  const days: { day: string; people: number; opens: number; taps: number }[] = [];
  for (let day = range.from; day <= range.to; day = addDaysToDate(day, 1)) {
    const { people, times } = viewsByDay.get(day) ?? NOBODY;
    days.push({ day, people, opens: times, taps: tapsByDay.get(day)?.times ?? 0 });
  }

  const savesByEvent = saves("s.event_id");
  const tapsByEvent = byKey(taps("c.event_id"));
  const savesByHost = saves(hostOf("s.event_id"));
  const tapsByHost = byKey(taps(hostOf("c.event_id")));
  return {
    views: total(viewDays),
    saves: sum(savesByEvent),
    booking: total(tapDays),
    days,
    hosts: views(hostOf("v.target_id"))
      .slice(0, TOP)
      .map(({ key, people, times }) => ({
        id: key,
        name: (db.query("SELECT name FROM organiser WHERE id = ?").get(key) as { name: string }).name,
        people,
        opens: times,
        saves: savesByHost.get(key) ?? 0,
        taps: tapsByHost.get(key)?.times ?? 0,
      })),
    events: views("v.target_id")
      .slice(0, TOP)
      .map(({ key, people, times }) => ({
        ...eventLine(db, key),
        people,
        opens: times,
        saves: savesByEvent.get(key) ?? 0,
        taps: tapsByEvent.get(key)?.times ?? 0,
      })),
    areas: views(VIEWER_AREA).map(({ key, people }) => ({ area: key, people })),
  };
}

/** The host's events, for a statement that binds the host as ?3. */
const HOST_EVENTS = "(SELECT id FROM event WHERE organiser_id = ?3)";

/** What Turnout did for one host over a range. Null when there is no such host. */
export function hostNumbers(db: Database, hostId: string, range: DayRange, excluded: readonly string[]) {
  const host = db.query("SELECT id, name FROM organiser WHERE id = ?").get(hostId) as { id: string; name: string } | null;
  if (host === null) return null;
  const bound = [...instants(range), hostId] as const;
  const boundExcluded = [...bound, JSON.stringify(excluded)] as const;
  const views = (key: string, where: string) => countPeople(db, viewRows(key, where), range.from, range.to, hostId);
  const eventViews = (key: string, where = "1") => views(key, `v.kind = 'event' AND v.target_id IN ${HOST_EVENTS} AND ${where}`);
  const taps = (key: string) => countPeople(db, tapRows(key, `c.event_id IN ${HOST_EVENTS}`), ...bound);
  const perEvent = (table: "event_save" | "attendance", at: "created_at" | "at") =>
    tally(
      db,
      `SELECT event_id AS key, COUNT(*) AS n FROM ${table}
       WHERE ${at} BETWEEN ?1 AND ?2 AND event_id IN ${HOST_EVENTS} AND ${notOurs("member_id", "?4")} GROUP BY event_id`,
      ...boundExcluded,
    );

  // The reel of a merged event plays under the event that stayed, as in the feed.
  const hostReels = `(SELECT r.id FROM reel r JOIN event own ON own.id = r.event_id WHERE COALESCE(own.merged_into, own.id) IN ${HOST_EVENTS})`;
  const reels = byKey(views("v.kind", `v.kind IN ('reel_seen', 'reel_watched') AND v.target_id IN ${hostReels}`));
  const page = byKey(views("v.kind", "v.kind IN ('host', 'host_website', 'host_instagram') AND v.target_id = ?3"));
  const sources = eventViews("v.source");
  const viewsByEvent = byKey(eventViews("v.target_id"));
  const fromReelByEvent = byKey(eventViews("v.target_id", "v.source = 'reel'"));
  const tapsByEvent = byKey(taps("c.event_id"));
  const saves = perEvent("event_save", "created_at");
  const went = perEvent("attendance", "at");
  const { followers } = db
    .query(
      `SELECT COUNT(DISTINCT member_id) AS followers FROM follow WHERE created_at BETWEEN ?1 AND ?2
         AND (organiser_id = ?3 OR series_id IN (SELECT id FROM series WHERE organiser_id = ?3)) AND ${notOurs("member_id", "?4")}`,
    )
    .get(...boundExcluded) as { followers: number };
  // Ours too: a visible review is on the host's public page, and the average here must be the one shown there.
  const reviews = db
    .query(
      `SELECT COUNT(*) AS count, ROUND(AVG(rating), 1) AS average FROM review
       WHERE state = 'visible' AND created_at BETWEEN ?1 AND ?2 AND event_id IN ${HOST_EVENTS}`,
    )
    .get(...bound) as { count: number; average: number | null };

  const seen = new Set([...viewsByEvent.keys(), ...saves.keys(), ...tapsByEvent.keys(), ...went.keys()]);
  return {
    host,
    reelSeen: reels.get("reel_seen") ?? NOBODY,
    reelWatched: reels.get("reel_watched") ?? NOBODY,
    openedFromReel: byKey(sources).get("reel") ?? NOBODY,
    eventViews: total(eventViews("v.day")),
    pageViews: page.get("host") ?? NOBODY,
    saves: sum(saves),
    followers,
    booking: total(taps(TAP_DAY)),
    bookingByChannel: taps("c.channel"),
    website: page.get("host_website") ?? NOBODY,
    instagram: page.get("host_instagram") ?? NOBODY,
    went: sum(went),
    reviews,
    sources,
    areas: eventViews(VIEWER_AREA).map(({ key, people }) => ({ area: key, people: people < SMALL_AREA ? null : people })),
    events: [...seen]
      .map((id) => ({
        ...eventLine(db, id),
        people: viewsByEvent.get(id)?.people ?? 0,
        opens: viewsByEvent.get(id)?.times ?? 0,
        fromReel: fromReelByEvent.get(id)?.people ?? 0,
        saves: saves.get(id) ?? 0,
        tapPeople: tapsByEvent.get(id)?.people ?? 0,
        taps: tapsByEvent.get(id)?.times ?? 0,
        went: went.get(id) ?? 0,
      }))
      .sort((a, b) => b.people - a.people || b.startsAt.localeCompare(a.startsAt)),
  };
}

export interface SearchGroup {
  /** As it was last typed. */
  text: string;
  searches: number;
  averageResults: number;
  /** Searches after which an event was opened. */
  opened: number;
  notFound: number;
  lastAt: string;
  /** What the latest of these searches found: above 0, the gap has been filled since. */
  lastResults: number;
}

/**
 * What people typed over a range, in one area or everywhere. The same words count together whatever their case and spaces. A search
 * found nothing when it had no exact match. Counts are searches, not people: no person is on the row.
 */
export function searchNumbers(db: Database, range: DayRange, area: string | null) {
  const inArea = `at BETWEEN ?1 AND ?2 AND (?3 IS NULL OR COALESCE(searcher_area, '${UNKNOWN_AREA}') = ?3)`;
  // `at` is only an hour, so the newest search is the one written last. SQLite takes the bare columns (`text`, `at`, `results`)
  // from the row MAX() found.
  const groups = db
    .query(
      `SELECT text, COUNT(*) AS searches, ROUND(AVG(results), 1) AS averageResults, COUNT(opened_event_id) AS opened,
              SUM(results = 0) AS notFound, at AS lastAt, results AS lastResults
       FROM search_log WHERE ${inArea} GROUP BY lower(replace(text, ' ', ''))
       ORDER BY searches DESC, lastAt DESC, MAX(rowid) DESC`,
    )
    .all(...instants(range), area) as SearchGroup[];
  return {
    searches: groups.reduce((total, group) => total + group.searches, 0),
    missing: groups
      .filter((group) => group.notFound > 0)
      .sort((a, b) => b.notFound - a.notFound || b.lastAt.localeCompare(a.lastAt))
      .slice(0, TOP_SEARCHES),
    top: groups.slice(0, TOP_SEARCHES),
    areas: db
      .query(
        `SELECT COALESCE(searcher_area, '${UNKNOWN_AREA}') AS area, COUNT(*) AS searches, SUM(results = 0) AS notFound
         FROM search_log WHERE at BETWEEN ?1 AND ?2 GROUP BY 1 ORDER BY searches DESC, area`,
      )
      .all(...instants(range)) as { area: string; searches: number; notFound: number }[],
    latest: db
      .query(
        `SELECT s.id, s.at, s.text, s.results, s.place, COALESCE(s.searcher_area, '${UNKNOWN_AREA}') AS area, e.title AS openedTitle
         FROM search_log s LEFT JOIN event e ON e.id = s.opened_event_id
         WHERE ${inArea} ORDER BY s.at DESC, s.rowid DESC LIMIT ${LATEST_SEARCHES}`,
      )
      .all(...instants(range), area) as {
      id: string;
      at: string;
      text: string;
      results: number;
      place: string;
      area: string;
      openedTitle: string | null;
    }[],
  };
}
