import type { Database } from "bun:sqlite";
import {
  type BookingState,
  CLICK_CHANNELS,
  type ClickChannel,
  type Follow,
  type FollowKind,
  type GoneSave,
  type SavedEvent,
} from "@turnout/contract/app/activity";
import { toComeBinds, toComeSql } from "../catalog/listability.js";
import { istCalendarDate, startOfDayIst } from "../utils/time.js";
import { ulid } from "../utils/ulid.js";
import { addDays, addMinutes } from "./dates.js";
import { changeComing, rememberTold } from "./eventChanges.js";
import { type EventTimes, eventEndsAt } from "./model/review.js";
import { DEFAULT_TUNABLES, type Tunables } from "./model/tunables.js";
import { addNotice } from "./notices.js";

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(", ");

const ACTIVITY_SQL = `
-- A member's saved event. Drives the event reminder.
CREATE TABLE IF NOT EXISTS event_save (
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES event(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  -- Set when the reminder notice is written, so the pass reads only saves still waiting for one.
  reminded_at TEXT,
  PRIMARY KEY (member_id, event_id)
) STRICT, WITHOUT ROWID;
-- The reminder pass walks events starting soon and joins their saves.
CREATE INDEX IF NOT EXISTS idx_event_save_event ON event_save(event_id) WHERE reminded_at IS NULL;

-- A member follows exactly one organiser or one series. Drives the new-date notice.
CREATE TABLE IF NOT EXISTS follow (
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  organiser_id TEXT REFERENCES organiser(id) ON DELETE CASCADE,
  series_id TEXT REFERENCES series(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  CHECK ((organiser_id IS NULL) <> (series_id IS NULL))
) STRICT;
CREATE UNIQUE INDEX IF NOT EXISTS uq_follow_organiser ON follow(organiser_id, member_id) WHERE organiser_id IS NOT NULL;
CREATE UNIQUE INDEX IF NOT EXISTS uq_follow_series ON follow(series_id, member_id) WHERE series_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_follow_member ON follow(member_id, created_at);

-- One opened booking link. Attribution: the day-90 measure and the basis of host billing. Erasure sets member_id to NULL and
-- keeps the row. anon_id is a random id from a cookie scoped to /go, never derived from a person.
CREATE TABLE IF NOT EXISTS outbound_click (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES event(id),
  member_id TEXT REFERENCES member(id) ON DELETE SET NULL,
  anon_id TEXT,
  channel TEXT NOT NULL CHECK (channel IN (${list(CLICK_CHANNELS)})),
  ref_code TEXT,
  at TEXT NOT NULL
) STRICT;
CREATE INDEX IF NOT EXISTS idx_outbound_click_event ON outbound_click(event_id, at);
CREATE INDEX IF NOT EXISTS idx_outbound_click_member ON outbound_click(member_id) WHERE member_id IS NOT NULL;

-- The member's own answer to "Did you book?" after opening a booking link. Their word, never proof of payment. One per member and
-- event; a later answer replaces it. Erasure deletes it.
CREATE TABLE IF NOT EXISTS booking_answer (
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES event(id) ON DELETE CASCADE,
  is_booked INTEGER NOT NULL CHECK (is_booked IN (0, 1)),
  answered_at TEXT NOT NULL,
  PRIMARY KEY (member_id, event_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_booking_answer_event ON booking_answer(event_id);
`;

/** Creates the activity tables. Runs after the social base, since every table here points at `member`. */
export function migrate(db: Database): void {
  db.exec(ACTIVITY_SQL);
}

/** The latest start a reminder is due for at `now`. */
const reminderHorizon = (now: Date, t: Tunables): string => addMinutes(now, t.eventReminderHours * 60).toISOString();

/**
 * Saves or unsaves an event. A save needs an event the catalogue lists that is not over; an unsave only needs the event to exist, so
 * a member can always take a save back. False when there is no such event; a repeat is fine.
 */
export function setEventSaved(
  db: Database,
  memberId: string,
  eventId: string,
  saved: boolean,
  now: Date,
  t: Tunables = DEFAULT_TUNABLES,
): boolean {
  if (!saved) {
    if (db.query("SELECT 1 FROM event WHERE id = ?").get(eventId) === null) return false;
    db.query("DELETE FROM event_save WHERE member_id = ? AND event_id = ?").run(memberId, eventId);
    return true;
  }
  const event = db
    .query("SELECT starts_at AS startsAt, ends_at AS endsAt, time_kind AS timeKind FROM listable_event WHERE id = ?")
    .get(eventId) as EventTimes | null;
  if (event === null || now.getTime() >= eventEndsAt(event, t).getTime()) return false;
  // A save made inside the reminder window counts as reminded: the member just looked at the event, so a push 30 s later is noise.
  rememberTold(db, eventId);
  const remindedAt = event.startsAt <= reminderHorizon(now, t) ? now.toISOString() : null;
  db.query("INSERT OR IGNORE INTO event_save (member_id, event_id, created_at, reminded_at) VALUES (?, ?, ?, ?)").run(
    memberId,
    eventId,
    now.toISOString(),
    remindedAt,
  );
  return true;
}

interface SavedRow {
  event_id: string;
  title: string;
  starts_at: string;
  time_kind: "timed" | "date-only";
  created_at: string;
  area: string;
  category: NonNullable<SavedEvent["category"]>;
  venue_name: string | null;
}

/** How many saves GET /saves returns. shortcut: no paging, add a cursor if a member ever saves more. */
export const SAVES_LIMIT = 500;

/**
 * The member's saves that are still listed and still to come, soonest first. A date-only event (stored at IST midnight) stays in
 * until its IST day ends, as in the catalogue.
 */
export function listSavedEvents(db: Database, memberId: string, now: Date): SavedEvent[] {
  const rows = db
    .query(
      `SELECT s.event_id, e.title, e.starts_at, e.time_kind, s.created_at, e.area, e.category, e.venue_name
       FROM event_save s JOIN listable_event e ON e.id = s.event_id
       WHERE s.member_id = ?3 AND ${toComeSql("e.")}
       ORDER BY e.starts_at, e.id LIMIT ?4`,
    )
    .all(...toComeBinds(now), memberId, SAVES_LIMIT) as SavedRow[];
  return rows.map(savedEvent);
}

const savedEvent = (row: SavedRow): SavedEvent => ({
  eventId: row.event_id,
  title: row.title,
  startsAt: row.starts_at,
  isAllDay: row.time_kind === "date-only",
  savedAt: row.created_at,
  area: row.area,
  category: row.category,
  venueName: row.venue_name,
});

/**
 * The member's saves that are not listed any more, until their day ends: called off by the operator, or listed by no site now.
 */
export function listGoneSaves(db: Database, memberId: string, now: Date): GoneSave[] {
  const rows = db
    .query(
      `SELECT s.event_id, e.title, e.starts_at, e.time_kind, s.created_at, e.area, e.category, e.state, e.venue_name
       FROM event_save s JOIN gone_event e ON e.id = s.event_id
       WHERE s.member_id = ?1 AND e.starts_at >= ?2
       ORDER BY e.starts_at, e.id LIMIT ?3`,
    )
    .all(memberId, startOfDayIst(istCalendarDate(now)), SAVES_LIMIT) as (SavedRow & { state: string })[];
  return rows.map((row) => ({ ...savedEvent(row), status: row.state === "delisted" ? "delisted" : "called_off" }));
}

const FOLLOW_COLUMN: Readonly<Record<FollowKind, "organiser_id" | "series_id">> = { organiser: "organiser_id", series: "series_id" };

/**
 * Follows or unfollows an organiser or a series. A follow needs one listed event of it, as the host page does, so a name nobody can
 * see stays unseen here too; an unfollow only needs the target to exist. False when there is no such target; a repeat is fine.
 */
export function setFollow(db: Database, memberId: string, kind: FollowKind, targetId: string, on: boolean, now: Date): boolean {
  const column = FOLLOW_COLUMN[kind];
  // The table and column names come from FollowKind, our own closed set.
  const target = on ? `SELECT 1 FROM listable_event WHERE ${column} = ? LIMIT 1` : `SELECT 1 FROM ${kind} WHERE id = ?`;
  if (db.query(target).get(targetId) === null) return false;
  if (on)
    db.query(`INSERT OR IGNORE INTO follow (member_id, ${column}, created_at) VALUES (?, ?, ?)`).run(memberId, targetId, now.toISOString());
  else db.query(`DELETE FROM follow WHERE member_id = ? AND ${column} = ?`).run(memberId, targetId);
  return true;
}

/** Everything the member follows, newest first. */
export function listFollows(db: Database, memberId: string): Follow[] {
  const rows = db
    .query(
      `SELECT f.organiser_id, f.series_id, f.created_at, COALESCE(o.name, s.title) AS name
       FROM follow f LEFT JOIN organiser o ON o.id = f.organiser_id LEFT JOIN series s ON s.id = f.series_id
       WHERE f.member_id = ? ORDER BY f.created_at DESC`,
    )
    .all(memberId) as { organiser_id: string | null; series_id: string | null; created_at: string; name: string }[];
  return rows.map((row) =>
    row.organiser_id !== null
      ? { kind: "organiser", id: row.organiser_id, name: row.name, followedAt: row.created_at }
      : // The CHECK on follow: exactly one of the two is set.
        { kind: "series", id: row.series_id as string, name: row.name, followedAt: row.created_at },
  );
}

export interface Click {
  eventId: string;
  channel: ClickChannel;
  memberId: string | null;
  anonId: string | null;
  refCode: string | null;
  now: Date;
}

type Bookable = EventTimes & { bookingUrl: string | null };

/** A listed event's booking link and times, or null when it is not listed or has no web link. */
function bookable(db: Database, eventId: string): { target: string; times: EventTimes } | null {
  const row = db
    .query(
      "SELECT booking_url AS bookingUrl, starts_at AS startsAt, ends_at AS endsAt, time_kind AS timeKind FROM listable_event WHERE id = ?",
    )
    .get(eventId) as Bookable | null;
  const target = row?.bookingUrl ?? null;
  return row !== null && target !== null && /^https?:\/\//i.test(target) && URL.canParse(target) ? { target, times: row } : null;
}

/** An event's booking link when the event is listed and has a web link, else null. */
export const bookingLink = (db: Database, eventId: string): string | null => bookable(db, eventId)?.target ?? null;

/**
 * Records an opened booking link and returns where it goes. Null, and nothing recorded, when the event has no `bookingLink`. A tap
 * once the event is over is not recorded either: old links are shared for good, and a host pays for taps that can book.
 */
export function recordClick(db: Database, click: Click, t: Pick<Tunables, "review"> = DEFAULT_TUNABLES): string | null {
  const found = bookable(db, click.eventId);
  if (found === null) return null;
  const { target, times } = found;
  if (click.now.getTime() >= eventEndsAt(times, t).getTime()) return target;
  db.query("INSERT INTO outbound_click (id, event_id, member_id, anon_id, channel, ref_code, at) VALUES (?, ?, ?, ?, ?, ?, ?)").run(
    ulid(click.now),
    click.eventId,
    click.memberId,
    click.anonId,
    click.channel,
    click.refCode,
    click.now.toISOString(),
  );
  return target;
}

/** Whether to ask the member "Did you book?" about a listed event, or null when there is no such listed event. */
export function bookingState(db: Database, memberId: string, eventId: string): BookingState | null {
  if (db.query("SELECT 1 FROM listable_event WHERE id = ?").get(eventId) === null) return null;
  const answer = db
    .query("SELECT is_booked, answered_at FROM booking_answer WHERE member_id = ? AND event_id = ?")
    .get(memberId, eventId) as {
    is_booked: number;
    answered_at: string;
  } | null;
  if (answer?.is_booked === 1) return "booked";
  // After a "not yet", only a newer visit to the booking page is worth asking about.
  const unanswered = db
    .query("SELECT 1 FROM outbound_click WHERE member_id = ? AND event_id = ? AND at > ? LIMIT 1")
    .get(memberId, eventId, answer?.answered_at ?? "");
  return unanswered === null ? "none" : "ask";
}

/**
 * Stores the member's answer, replacing an earlier one. False when there is no such event: a yes needs a listed one, while a no only
 * needs the event to exist, so a yes can always be taken back.
 */
export function setBookingAnswer(db: Database, memberId: string, eventId: string, booked: boolean, now: Date): boolean {
  if (db.query(`SELECT 1 FROM ${booked ? "listable_event" : "event"} WHERE id = ?`).get(eventId) === null) return false;
  if (booked) rememberTold(db, eventId);
  db.query(
    `INSERT INTO booking_answer (member_id, event_id, is_booked, answered_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (member_id, event_id) DO UPDATE SET is_booked = excluded.is_booked, answered_at = excluded.answered_at`,
  ).run(memberId, eventId, booked ? 1 : 0, now.toISOString());
  return true;
}

/** Erasure: saves, follows and booking answers go, clicks stay as counts with no member. Runs inside `eraseMember`'s transaction. */
export function eraseActivity(db: Database, memberId: string): void {
  db.query("DELETE FROM event_save WHERE member_id = ?").run(memberId);
  db.query("DELETE FROM follow WHERE member_id = ?").run(memberId);
  db.query("DELETE FROM booking_answer WHERE member_id = ?").run(memberId);
  db.query("UPDATE outbound_click SET member_id = NULL WHERE member_id = ?").run(memberId);
}

/**
 * Writes an `event_reminder` for each save whose event is listed and starts within `eventReminderHours`, once per save. Rows in
 * state "not reminded" due before now plus the window: the partial index on unreminded saves and the event start index find
 * them, and `reminded_at` makes a second pass a no-op. Only active members get one. While members are about to be told that the event
 * changed, its reminder waits, and that notice then stands for it (`eventChanges.ts`). Returns how many notices were written.
 */
export function queueEventReminders(db: Database, now: Date, t: Tunables = DEFAULT_TUNABLES): number {
  return db
    .transaction(() => {
      const due = db
        .query(
          `SELECT s.member_id, s.event_id, e.starts_at
           FROM event e JOIN event_save s ON s.event_id = e.id AND s.reminded_at IS NULL
           JOIN member m ON m.id = s.member_id AND m.state = 'active'
           WHERE e.state = 'active' AND e.starts_at > ?1 AND e.starts_at <= ?2
             AND EXISTS (SELECT 1 FROM listable_event l WHERE l.id = e.id)`,
        )
        .all(now.toISOString(), reminderHorizon(now, t)) as { member_id: string; event_id: string; starts_at: string }[];
      const mark = db.query("UPDATE event_save SET reminded_at = ? WHERE member_id = ? AND event_id = ?");
      let written = 0;
      for (const { member_id, event_id, starts_at } of due) {
        if (changeComing(db, event_id, starts_at, t)) continue;
        const id = addNotice(
          db,
          {
            memberId: member_id,
            kind: "event_reminder",
            planId: null,
            groupId: null,
            eventId: event_id,
            dedupeKey: `event_reminder:${member_id}:${event_id}`,
            now,
          },
          t,
        );
        if (id !== null) written++;
        mark.run(now.toISOString(), member_id, event_id);
      }
      return written;
    })
    .immediate();
}

/**
 * Writes a `new_date_from_followed` for each listed, upcoming event of a followed organiser or series that was created after the
 * follow, once per member and event (the notice's dedupe key, also checked in the filter so a pass skips what it already wrote).
 * Notice rows are swept after `noticeRetentionDays`, so an event older than that is left out: its notice may be gone already.
 * Following both an event's organiser and its series still gives one notice. Returns how many notices were written.
 */
export function queueNewDateNotices(db: Database, now: Date, t: Tunables = DEFAULT_TUNABLES): number {
  const oldest = addDays(now, -t.noticeRetentionDays).toISOString();
  return db
    .transaction(() => {
      const due = db
        .query(
          `WITH followed AS (
             SELECT f.member_id, e.id AS event_id FROM follow f
             JOIN event e ON e.organiser_id = f.organiser_id AND e.state = 'active' AND e.starts_at > ?1
               AND e.created_at > f.created_at AND e.created_at >= ?2
             UNION
             SELECT f.member_id, e.id FROM follow f
             JOIN event e ON e.series_id = f.series_id AND e.state = 'active' AND e.starts_at > ?1
               AND e.created_at > f.created_at AND e.created_at >= ?2
           )
           SELECT x.member_id, x.event_id FROM followed x
           JOIN member m ON m.id = x.member_id AND m.state = 'active'
           WHERE NOT EXISTS (SELECT 1 FROM notice n WHERE n.dedupe_key = 'new_date:' || x.member_id || ':' || x.event_id)
             AND EXISTS (SELECT 1 FROM listable_event l WHERE l.id = x.event_id)`,
        )
        .all(now.toISOString(), oldest) as { member_id: string; event_id: string }[];
      let written = 0;
      for (const { member_id, event_id } of due) {
        const id = addNotice(
          db,
          {
            memberId: member_id,
            kind: "new_date_from_followed",
            planId: null,
            groupId: null,
            eventId: event_id,
            dedupeKey: `new_date:${member_id}:${event_id}`,
            now,
          },
          t,
        );
        if (id !== null) written++;
      }
      return written;
    })
    .immediate();
}
