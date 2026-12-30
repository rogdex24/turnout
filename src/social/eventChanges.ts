import type { Database } from "bun:sqlite";
import type { EventChange, EventTime } from "@turnout/contract/app/activity";
import { sameStart } from "@turnout/contract/eventStart";
import { areaLabel } from "../catalog/area.js";
import { type Place, readPlace, samePlace } from "../catalog/place.js";
import { istCalendarDate, startOfDayIst } from "../utils/time.js";
import { aheadUntil, type Start } from "./model/eventChange.js";
import { eventEndsAt } from "./model/review.js";
import { DEFAULT_TUNABLES, type Tunables } from "./model/tunables.js";
import { addNotice } from "./notices.js";

/**
 * Tells members when an event they plan to go to moves or is called off. What they were last told is kept once per event, not per
 * member: everyone with a plan for the event before the change is told the same thing at the same time, and someone who makes a plan
 * later has seen the event as it is now. So the table says nothing about anyone.
 */
const EVENT_TOLD_SQL = `
-- What the members who plan to go to an event were last told about it. The row is made with the first plan (a save, "I'm coming", "I'm
-- going alone", "yes, booked") from what the event says then, and goes once the event is over. pending is a new value that members were
-- not told yet, and pending_since is when the event took it. sent_at is when they were last told of a change; null until then.
CREATE TABLE IF NOT EXISTS event_told (
  event_id TEXT PRIMARY KEY REFERENCES event(id) ON DELETE CASCADE,
  starts_at TEXT NOT NULL,
  time_kind TEXT NOT NULL CHECK (time_kind IN ('timed', 'date-only')),
  venue_id TEXT REFERENCES venue(id),
  venue_name TEXT,
  is_called_off INTEGER NOT NULL DEFAULT 0 CHECK (is_called_off IN (0, 1)),
  sent_at TEXT,
  pending TEXT,
  pending_since TEXT,
  CHECK ((pending IS NULL) = (pending_since IS NULL))
) STRICT, WITHOUT ROWID;
`;

/** Creates the event_told table. Runs after the catalog and before the first plan is stored. */
export function migrate(db: Database): void {
  db.exec(EVENT_TOLD_SQL);
}

/** The plans members have for an event, with when each was made. A "yes, booked" counts, a "not yet" does not. */
const PLANS = `(
  SELECT event_id, member_id, created_at AS at FROM event_save
  UNION ALL SELECT event_id, member_id, created_at FROM going_alone
  UNION ALL SELECT event_id, member_id, created_at FROM rsvp WHERE left_at IS NULL
  UNION ALL SELECT event_id, member_id, answered_at FROM booking_answer WHERE is_booked = 1)`;

const TELL =
  "INSERT OR IGNORE INTO event_told (event_id, starts_at, time_kind, venue_id, venue_name) SELECT id, starts_at, time_kind, venue_id, venue_name FROM";

/**
 * Called with every plan a member makes, in the same step: from now on a change is measured against what they saw. Also before an event
 * is called off, for one that left the catalogue before this table existed.
 */
export function rememberTold(db: Database, eventId: string): void {
  db.query(`${TELL} event_summary WHERE id = ?`).run(eventId);
}

/** The active members whose plan for the event is older than `before`: a later one was made with the change in view. */
function planners(db: Database, eventId: string, before: string): string[] {
  const rows = db
    .query(
      `SELECT p.member_id AS id FROM ${PLANS} p JOIN member m ON m.id = p.member_id AND m.state = 'active'
       WHERE p.event_id = ? GROUP BY p.member_id HAVING MIN(p.at) < ? ORDER BY p.member_id`,
    )
    .all(eventId, before) as { id: string }[];
  return rows.map((row) => row.id);
}

/** How many members hear of it when the event is called off now. */
export const countPlanners = (db: Database, eventId: string, now: Date): number => planners(db, eventId, now.toISOString()).length;

interface ToldRow {
  /** The event the plans are for. */
  toldId: string;
  /** The event they are about now: the same one, or the one dedupe merged it into. */
  eventId: string;
  toldStart: string;
  toldKind: Start["timeKind"];
  toldVenueId: string | null;
  toldName: string | null;
  toldOff: number;
  sentAt: string | null;
  pending: string | null;
  pendingSince: string | null;
  startsAt: string;
  timeKind: Start["timeKind"];
  endsAt: string | null;
  venueId: string | null;
  venueName: string | null;
  updatedAt: string;
  listed: number;
  calledOff: number;
}

/**
 * Whether members are about to hear that this event changed, so its reminder waits. Not when they would hear of it only shortly before
 * the start, as with a source that keeps flipping between two values: then the reminder goes out without it.
 */
export function changeComing(db: Database, eventId: string, startsAt: string, t: Tunables): boolean {
  const row = db
    .query("SELECT pending_since AS since, sent_at AS sentAt FROM event_told WHERE event_id = ? AND pending IS NOT NULL")
    .get(eventId) as { since: string; sentAt: string | null } | null;
  if (row === null) return false;
  const { settleMinutes, againMinutes, reminderByMinutes } = t.eventChange;
  const settled = Date.parse(row.since) + settleMinutes * 60_000;
  const again = row.sentAt === null ? 0 : Date.parse(row.sentAt) + againMinutes * 60_000;
  return Math.max(settled, again) < Date.parse(startsAt) - reminderByMinutes * 60_000;
}

/** What an `event_changed` notice keeps. What the event says now is read from the event, so the two never disagree. */
interface ChangeDetail {
  time: EventTime | null;
  /** The venue row it was at, to compare places by, and the name members saw. */
  place: { id: string | null; name: string } | null;
  backOn: boolean;
}

const asTime = (start: Start): EventTime => ({ startsAt: start.startsAt, isAllDay: start.timeKind === "date-only" });

/**
 * The ticker's pass: compares each event members have plans for with what they were last told, and writes one `event_changed` or
 * `event_called_off` per member once a new value has held for `settleMinutes`. An event that is neither listed nor called off is left
 * as it is, so a listing that goes and comes back says nothing. A change that came after the start they were told says nothing either:
 * that is a listing moving on to its next date. An event that dedupe merged into another is compared with that one, and then its plans
 * move there. Returns how many notices were written.
 *
 * shortcut: a plan made while a new value settles counts as made with it in view, so if the event goes back in those minutes that
 * member is not told; keep the told value per member if sources start to flip often.
 */
export function queueEventChanges(db: Database, now: Date, t: Tunables = DEFAULT_TUNABLES): number {
  const at = now.toISOString();
  return db
    .transaction(() => {
      // Plans made before this table existed start from what the event says today.
      db.query(
        `${TELL} listable_event WHERE starts_at >= ? AND id IN (SELECT event_id FROM ${PLANS}) AND id NOT IN (SELECT event_id FROM event_told)`,
      ).run(startOfDayIst(istCalendarDate(now)));
      const rows = db
        .query(
          `SELECT t.event_id AS toldId, e.id AS eventId, t.starts_at AS toldStart, t.time_kind AS toldKind, t.venue_id AS toldVenueId, t.venue_name AS toldName,
                  t.is_called_off AS toldOff, t.sent_at AS sentAt, t.pending, t.pending_since AS pendingSince,
                  e.starts_at AS startsAt, e.time_kind AS timeKind, e.ends_at AS endsAt, e.venue_id AS venueId, e.venue_name AS venueName,
                  -- For a merged event the change is the merge, however long the other one has been as it is.
                  CASE WHEN own.merged_into IS NULL THEN e.updated_at ELSE own.updated_at END AS updatedAt,
                  EXISTS (SELECT 1 FROM listable_event l WHERE l.id = e.id) AS listed,
                  e.state = 'cancelled' AS calledOff
           FROM event_told t JOIN event own ON own.id = t.event_id JOIN event_summary e ON e.id = COALESCE(own.merged_into, own.id)`,
        )
        .all() as ToldRow[];
      let written = 0;
      for (const row of rows) {
        written += check(db, row, now, at, t);
        if (row.toldId !== row.eventId) movePlans(db, row.toldId, row.eventId);
      }
      return written;
    })
    .immediate();
}

/**
 * The plans for an event that was merged into another are for that one now, once their members know what moved. Someone with a plan for
 * both keeps the one they have there. Saying "tell the host" was for one host, so it does not go along to another.
 */
function movePlans(db: Database, from: string, into: string): void {
  if (db.query("SELECT 1 FROM event_told WHERE event_id = ? AND pending IS NULL").get(from) === null) return;
  db.query(
    `UPDATE going_alone SET tell_host = 0 WHERE event_id = ?1
       AND (SELECT organiser_id FROM event WHERE id = ?1) IS NOT (SELECT organiser_id FROM event WHERE id = ?2)`,
  ).run(from, into);
  for (const table of ["event_save", "going_alone", "rsvp", "booking_answer", "event_told"]) {
    db.query(`UPDATE OR IGNORE ${table} SET event_id = ? WHERE event_id = ?`).run(into, from);
    db.query(`DELETE FROM ${table} WHERE event_id = ?`).run(from);
  }
}

function check(db: Database, row: ToldRow, now: Date, at: string, t: Tunables): number {
  const told: Start = { startsAt: row.toldStart, timeKind: row.toldKind };
  const next: Start = { startsAt: row.startsAt, timeKind: row.timeKind };
  const over = Math.max(
    ...[
      { ...told, endsAt: null },
      { ...next, endsAt: row.endsAt },
    ].map((times) => eventEndsAt(times, t).getTime()),
  );
  if (now.getTime() >= over) {
    db.query("DELETE FROM event_told WHERE event_id = ?").run(row.toldId);
    return 0;
  }
  const off = row.calledOff === 1;
  if (!off && row.listed === 0) return 0;

  const backOn = !off && row.toldOff === 1;
  const moved = !off && !sameStart(asTime(told), asTime(next));
  const elsewhere = !off && row.toldVenueId !== row.venueId && !samePlace(readPlace(db, row.toldVenueId), readPlace(db, row.venueId));
  if (off ? row.toldOff === 1 : !backOn && !moved && !elsewhere) {
    // Nothing to tell. A time that came to a day, and a new row or spelling of the same place, are what counts from now on. A small move
    // is not: many of them add up to one that matters.
    const start = told.timeKind === "date-only" && next.timeKind === "timed" && !off ? next : told;
    const venue = off ? { id: row.toldVenueId, name: row.toldName } : { id: row.venueId, name: row.venueName };
    remember(db, row.toldId, start, venue, off, row.sentAt);
    return 0;
  }

  const value = JSON.stringify(off ? "called off" : [next.startsAt, next.timeKind, row.venueId]);
  let since = row.pendingSince;
  if (row.pending !== value || since === null) {
    since = row.updatedAt < at ? row.updatedAt : at;
    db.query("UPDATE event_told SET pending = ?, pending_since = ? WHERE event_id = ?").run(value, since, row.toldId);
  }
  // Called off counts until the event would have ended, for whoever is late or comes on its last day. A move counts only while the old
  // start is still ahead.
  if (!off && !backOn && Date.parse(since) >= aheadUntil(told)) {
    remember(db, row.toldId, next, { id: row.venueId, name: row.venueName }, off, row.sentAt);
    return 0;
  }
  // A merge does not go back, so there is nothing to wait for.
  const merged = row.toldId !== row.eventId;
  if (!merged && now.getTime() < Date.parse(since) + t.eventChange.settleMinutes * 60_000) return 0;
  // A second move soon after one they were told may be the source going back, so it waits. Called off, and on again, never do.
  if (!merged && !off && !backOn && row.sentAt !== null && now.getTime() < Date.parse(row.sentAt) + t.eventChange.againMinutes * 60_000)
    return 0;

  const detail: ChangeDetail | undefined = off
    ? undefined
    : {
        time: moved ? asTime(told) : null,
        place: elsewhere && row.toldName !== null ? { id: row.toldVenueId, name: row.toldName } : null,
        backOn,
      };
  // A change told inside the reminder's window stands for the reminder: the page it opens says when the event is.
  const reminds = !off && Date.parse(row.startsAt) <= now.getTime() + t.eventReminderHours * 3_600_000;
  const reminded = db.query("UPDATE event_save SET reminded_at = ? WHERE member_id = ? AND event_id IN (?, ?) AND reminded_at IS NULL");
  let written = 0;
  for (const memberId of planners(db, row.toldId, since)) {
    if (reminds) reminded.run(at, memberId, row.toldId, row.eventId);
    const id = addNotice(
      db,
      {
        memberId,
        kind: off ? "event_called_off" : "event_changed",
        planId: null,
        groupId: null,
        eventId: row.eventId,
        dedupeKey: `event_change:${memberId}:${row.eventId}:${since}:${value}`,
        detail,
        now,
      },
      t,
    );
    if (id !== null) written++;
  }
  // Called off says nothing of a move, so one that was still pending is told if the event is on again.
  if (off) remember(db, row.toldId, told, { id: row.toldVenueId, name: row.toldName }, true, at);
  else remember(db, row.toldId, next, { id: row.venueId, name: row.venueName }, false, at);
  return written;
}

/** Stores what members know now, with nothing pending. Writes only on a change, so a quiet pass over many events writes nothing. */
function remember(
  db: Database,
  eventId: string,
  start: Start,
  venue: { id: string | null; name: string | null },
  off: boolean,
  sentAt: string | null,
): void {
  db.query(
    `UPDATE event_told SET starts_at = ?2, time_kind = ?3, venue_id = ?4, venue_name = ?5, is_called_off = ?6, sent_at = ?7,
       pending = NULL, pending_since = NULL
     WHERE event_id = ?1 AND (starts_at, time_kind, venue_id, venue_name, is_called_off, sent_at, pending)
       IS NOT (?2, ?3, ?4, ?5, ?6, ?7, NULL)`,
  ).run(eventId, start.startsAt, start.timeKind, venue.id, venue.name, off ? 1 : 0, sentAt);
}

/** Two places as one line can name them. Two branches of one name are told apart by their areas, or at least said to be two. */
function placeNames(was: Place & { name: string }, now: Place & { name: string }): { was: string; now: string } {
  if (was.name.trim().toLowerCase() !== now.name.trim().toLowerCase()) return { was: was.name, now: now.name };
  if (was.area !== now.area && ![was.area, now.area].includes("other") && was.area !== null && now.area !== null) {
    return { was: `${was.name}, ${areaLabel(was.area)}`, now: `${now.name}, ${areaLabel(now.area)}` };
  }
  return { was: was.name, now: `another ${now.name}` };
}

/**
 * What moved for this member, one entry per listed event that has not started, from the notices they were sent against what the event
 * says now: the first start and place they had, so two moves read as one, and a move that was taken back reads as none.
 * shortcut: a notice goes after `noticeRetentionDays`, and the line with it; keep the change elsewhere if events move months ahead.
 */
export function memberEventChanges(db: Database, memberId: string, now: Date): EventChange[] {
  const rows = db
    .query(
      `SELECT n.event_id AS eventId, n.detail, e.starts_at AS startsAt, e.time_kind AS timeKind, e.venue_id AS venueId, e.venue_name AS venueName
       FROM notice n JOIN listable_event e ON e.id = n.event_id
       WHERE n.member_id = ? AND n.kind = 'event_changed' ORDER BY n.id`,
    )
    .all(memberId) as (Start & { eventId: string; detail: string; venueId: string | null; venueName: string | null })[];
  const changes: EventChange[] = [];
  for (const eventId of new Set(rows.map((row) => row.eventId))) {
    const sent = rows.filter((row) => row.eventId === eventId);
    const event = sent[0]!; // the id comes from a row
    if (now.getTime() >= aheadUntil(event)) continue;
    // Only this module writes the detail of this kind, and it always does.
    const details = sent.map((row) => JSON.parse(row.detail) as ChangeDetail);
    const was = details.find((detail) => detail.time !== null)?.time ?? null;
    const wasAt = details.find((detail) => detail.place !== null)?.place ?? null;
    const from = wasAt && { ...readPlace(db, wasAt.id), name: wasAt.name };
    const to = event.venueName === null ? null : { ...readPlace(db, event.venueId), name: event.venueName };
    const moved = was !== null && !sameStart(was, asTime(event));
    const change: EventChange = {
      eventId,
      time: moved ? { was, now: asTime(event) } : null,
      place: from && to && !samePlace(from, to) ? placeNames(from, to) : null,
      backOn: details.at(-1)?.backOn === true,
    };
    if (change.time || change.place || change.backOn) changes.push(change);
  }
  return changes;
}
