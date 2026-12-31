import type { Database } from "bun:sqlite";
import {
  type MyReview,
  NEWCOMER_FRIENDLY,
  type PassportStamp,
  REVIEW_BODY_MAX,
  REVIEW_STATES,
  type ReviewWindow as ReviewWindowState,
  type ReviewWriteRequest,
} from "@turnout/contract/app/reviews";
import { ulid } from "../utils/ulid.js";
import { canSayAttended, type EventTimes, reviewRequestDue, reviewWindow } from "./model/review.js";
import type { Tunables } from "./model/tunables.js";
import { addNotice } from "./notices.js";

export const ATTENDANCE_METHODS = ["self_report", "door_code", "host_marked"] as const;

const list = (values: readonly string[]) => values.map((v) => `'${v}'`).join(", ");

const REVIEWS_SQL = `-- "I went": one row per member per event. Erasure deletes it.
CREATE TABLE IF NOT EXISTS attendance (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES event(id),
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  method TEXT NOT NULL CHECK (method IN (${list(ATTENDANCE_METHODS)})),
  at TEXT NOT NULL,
  UNIQUE (event_id, member_id),
  -- The target of the review's composite key, so a review's attendance is always the same event and member.
  UNIQUE (id, event_id, member_id)
) STRICT;
CREATE INDEX IF NOT EXISTS idx_attendance_member ON attendance(member_id);

-- A member's review of an event they went to. Hidden and removed reviews are kept for moderation and never shown.
CREATE TABLE IF NOT EXISTS review (
  id TEXT PRIMARY KEY,
  event_id TEXT NOT NULL REFERENCES event(id),
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  attendance_id TEXT NOT NULL,
  rating INTEGER NOT NULL CHECK (rating BETWEEN 1 AND 5),
  newcomer_friendly TEXT NOT NULL CHECK (newcomer_friendly IN (${list(NEWCOMER_FRIENDLY)})),
  was_welcomed INTEGER NOT NULL CHECK (was_welcomed IN (0, 1)),
  would_return INTEGER NOT NULL CHECK (would_return IN (0, 1)),
  body TEXT CHECK (body IS NULL OR length(body) BETWEEN 1 AND ${REVIEW_BODY_MAX}),
  state TEXT NOT NULL DEFAULT 'visible' CHECK (state IN (${list(REVIEW_STATES)})),
  -- Written by the operator for the host until organiser accounts exist. Once only.
  host_reply TEXT CHECK (host_reply IS NULL OR length(host_reply) BETWEEN 1 AND ${REVIEW_BODY_MAX}),
  host_replied_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE (event_id, member_id),
  FOREIGN KEY (attendance_id, event_id, member_id) REFERENCES attendance(id, event_id, member_id) ON DELETE CASCADE,
  CHECK ((host_reply IS NULL) = (host_replied_at IS NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS idx_review_event ON review(event_id, state, id);
CREATE INDEX IF NOT EXISTS idx_review_attendance ON review(attendance_id, event_id, member_id);
CREATE INDEX IF NOT EXISTS idx_review_state ON review(state, id);
`;

/** Creates the attendance and review tables. Runs after the social base: the keys point at `member` and `event`. */
export function migrate(db: Database): void {
  db.exec(REVIEWS_SQL);
}

/** The times of a listed event, or null when there is no such listed event. */
function listedEventTimes(db: Database, eventId: string): EventTimes | null {
  return db
    .query("SELECT starts_at AS startsAt, ends_at AS endsAt, time_kind AS timeKind FROM listable_event WHERE id = ?")
    .get(eventId) as EventTimes | null;
}

/** Where a listed event is in the review rules, or null when there is no such listed event. */
export function eventReviewWindow(db: Database, eventId: string, now: Date, t: Pick<Tunables, "review">): ReviewWindowState | null {
  const event = listedEventTimes(db, eventId);
  if (event === null) return null;
  return canSayAttended(event, now) ? reviewWindow(event, now, t) : "not_started";
}

export type AttendResult = { ok: true } | { ok: false; error: "not_found" | "not_started" };

/** "I went", reported by the member. Only once the event has started; a repeat is fine and keeps the first row. */
export function markAttended(db: Database, memberId: string, eventId: string, now: Date): AttendResult {
  const event = listedEventTimes(db, eventId);
  if (event === null) return { ok: false, error: "not_found" };
  if (!canSayAttended(event, now)) return { ok: false, error: "not_started" };
  db.query("INSERT OR IGNORE INTO attendance (id, event_id, member_id, method, at) VALUES (?, ?, ?, 'self_report', ?)").run(
    ulid(now),
    eventId,
    memberId,
    now.toISOString(),
  );
  return { ok: true };
}

export function hasAttended(db: Database, memberId: string, eventId: string): boolean {
  return db.query("SELECT 1 FROM attendance WHERE event_id = ? AND member_id = ?").get(eventId, memberId) !== null;
}

/** Far more than anyone's evenings, so one answer stays small. */
const PASSPORT_MAX = 500;

/**
 * Every event the member said they went to, newest start first. It reads `event` and not only the listed ones, because these are the
 * member's own rows: a source we switch off or an event called off later takes no stamp away. `openId` follows `mergedInto`.
 * One evening is one stamp: of rows whose events dedupe merged into one, it shows that one's, or else the first by id.
 */
export function passportOf(db: Database, memberId: string): PassportStamp[] {
  return db
    .query(
      // The stamps are cut to the limit first, so only those are looked up in listable_event.
      `SELECT e.id AS eventId, e.title, o.name AS hostName, e.category, e.area, e.starts_at AS startsAt, e.time_kind AS timeKind,
              COALESCE((SELECT id FROM listable_event WHERE id = e.id), (SELECT id FROM listable_event WHERE id = e.merged_into)) AS openId
       FROM (SELECT id FROM (
               SELECT e.id, e.starts_at, ROW_NUMBER() OVER (
                 PARTITION BY COALESCE(e.merged_into, e.id) ORDER BY e.merged_into IS NOT NULL, e.id) AS nth
               FROM attendance a JOIN event e ON e.id = a.event_id WHERE a.member_id = ?)
             WHERE nth = 1 ORDER BY starts_at DESC, id LIMIT ${PASSPORT_MAX}) stamp
       JOIN event e ON e.id = stamp.id LEFT JOIN organiser o ON o.id = e.organiser_id
       ORDER BY e.starts_at DESC, e.id`,
    )
    .all(memberId) as PassportStamp[];
}

/**
 * Forgets that the member went, and their review with it (the foreign key's cascade). False, and nothing changes, while the operator has
 * hidden or removed that review: otherwise its writer could delete it and post it again. True also when there was nothing to remove.
 * The rows of events merged with this one go too: the passport shows them as one stamp, so none may stay behind unseen.
 */
export function removeAttendance(db: Database, memberId: string, eventId: string): boolean {
  return db
    .transaction(() => {
      const rows = db
        .query(
          `SELECT a.id, r.state FROM attendance a JOIN event e ON e.id = a.event_id LEFT JOIN review r ON r.attendance_id = a.id
           WHERE a.member_id = ? AND COALESCE(e.merged_into, e.id) = (SELECT COALESCE(merged_into, id) FROM event WHERE id = ?)`,
        )
        .all(memberId, eventId) as { id: string; state: MyReview["state"] | null }[];
      if (rows.some((row) => row.state !== null && row.state !== "visible")) return false;
      for (const row of rows) db.query("DELETE FROM attendance WHERE id = ?").run(row.id);
      return true;
    })
    .immediate();
}

interface ReviewRow {
  id: string;
  event_id: string;
  member_id: string;
  rating: number;
  newcomer_friendly: MyReview["newcomerFriendly"];
  was_welcomed: number;
  would_return: number;
  body: string | null;
  state: MyReview["state"];
  host_reply: string | null;
  host_replied_at: string | null;
  created_at: string;
  updated_at: string;
}

const toMine = (row: ReviewRow): MyReview => ({
  id: row.id,
  rating: row.rating,
  newcomerFriendly: row.newcomer_friendly,
  wasWelcomed: row.was_welcomed === 1,
  wouldReturn: row.would_return === 1,
  body: row.body,
  createdAt: row.created_at,
  updatedAt: row.updated_at,
  hostReply: row.host_reply,
  hostRepliedAt: row.host_replied_at,
  state: row.state,
});

export function myReview(db: Database, memberId: string, eventId: string): MyReview | null {
  const row = db.query("SELECT * FROM review WHERE event_id = ? AND member_id = ?").get(eventId, memberId) as ReviewRow | null;
  return row === null ? null : toMine(row);
}

export type WriteReviewResult =
  | { ok: true; review: MyReview }
  | { ok: false; error: "not_found" | "no_attendance" | "removed" | "not_ended" | "closed" };

/**
 * Writes or replaces the member's review. Needs their attendance, the event over, and the window still open. An edit keeps the
 * moderation state and any host reply, so editing never brings back a hidden review. A removed review cannot be edited.
 */
export function writeReview(
  db: Database,
  memberId: string,
  eventId: string,
  input: Omit<ReviewWriteRequest, "body"> & { body: string | null },
  now: Date,
  t: Pick<Tunables, "review">,
): WriteReviewResult {
  return db
    .transaction((): WriteReviewResult => {
      const event = listedEventTimes(db, eventId);
      if (event === null) return { ok: false, error: "not_found" };
      const attendance = db.query("SELECT id FROM attendance WHERE event_id = ? AND member_id = ?").get(eventId, memberId) as {
        id: string;
      } | null;
      if (attendance === null) return { ok: false, error: "no_attendance" };
      if (myReview(db, memberId, eventId)?.state === "removed") return { ok: false, error: "removed" };
      const window = reviewWindow(event, now, t);
      if (window !== "open") return { ok: false, error: window };
      const at = now.toISOString();
      db.query(
        `INSERT INTO review (id, event_id, member_id, attendance_id, rating, newcomer_friendly, was_welcomed, would_return, body,
                             created_at, updated_at)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?10)
         ON CONFLICT (event_id, member_id) DO UPDATE SET rating = excluded.rating, newcomer_friendly = excluded.newcomer_friendly,
           was_welcomed = excluded.was_welcomed, would_return = excluded.would_return, body = excluded.body, updated_at = excluded.updated_at`,
      ).run(
        ulid(now),
        eventId,
        memberId,
        attendance.id,
        input.rating,
        input.newcomerFriendly,
        input.wasWelcomed ? 1 : 0,
        input.wouldReturn ? 1 : 0,
        input.body,
        at,
      );
      return { ok: true, review: myReview(db, memberId, eventId) as MyReview };
    })
    .immediate();
}

/**
 * The ticker's pass: a `review_request` notice the morning after a listed event, to each active member who said they went, saved it
 * or tapped to book it, and has not reviewed it yet, while the review window is open. The dedupe key makes it once per member per
 * event, however often it runs.
 * shortcut: still scans event_save, whose event index is partial; add a full index on event_id when saves grow large.
 */
export function queueReviewRequests(db: Database, now: Date, t: Tunables): number {
  const oldestEnd = new Date(now.getTime() - (t.review.windowDays + 2) * 86_400_000).toISOString();
  // In each branch of the union, or every row ever written goes into it and through the joins on every pass.
  const recent = "SELECT id FROM event WHERE starts_at <= ?1 AND (starts_at >= ?2 OR ends_at >= ?2)";
  const rows = db
    .query(
      `SELECT a.member_id AS memberId, e.id AS eventId, e.starts_at AS startsAt, e.ends_at AS endsAt, e.time_kind AS timeKind
       FROM (SELECT member_id, event_id FROM attendance WHERE event_id IN (${recent})
             UNION SELECT member_id, event_id FROM event_save WHERE event_id IN (${recent})
             UNION SELECT member_id, event_id FROM outbound_click WHERE member_id IS NOT NULL AND event_id IN (${recent})) a
       JOIN event e ON e.id = a.event_id
       JOIN member m ON m.id = a.member_id AND m.state = 'active'
       WHERE NOT EXISTS (SELECT 1 FROM review r WHERE r.event_id = a.event_id AND r.member_id = a.member_id)
         AND NOT EXISTS (SELECT 1 FROM notice n WHERE n.dedupe_key = 'review_request:' || a.event_id || ':' || a.member_id)
         AND EXISTS (SELECT 1 FROM listable_event l WHERE l.id = e.id)`,
    )
    .all(now.toISOString(), oldestEnd) as (EventTimes & { memberId: string; eventId: string })[];
  let added = 0;
  for (const row of rows) {
    if (!reviewRequestDue(row, now, t)) continue;
    const id = addNotice(
      db,
      {
        memberId: row.memberId,
        kind: "review_request",
        planId: null,
        groupId: null,
        eventId: row.eventId,
        dedupeKey: `review_request:${row.eventId}:${row.memberId}`,
        now,
      },
      t,
    );
    if (id !== null) added++;
  }
  return added;
}

export type ModerationState = MyReview["state"];

/** Sets a review's moderation state. Returns the previous state, or null when there is no such review. The operator calls it. */
export function setReviewState(db: Database, reviewId: string, state: ModerationState): ModerationState | null {
  const row = db.query("SELECT state FROM review WHERE id = ?").get(reviewId) as { state: ModerationState } | null;
  if (row === null) return null;
  if (row.state !== state) db.query("UPDATE review SET state = ? WHERE id = ?").run(state, reviewId);
  return row.state;
}

export type HostReplyResult = { ok: true; memberId: string; eventId: string } | { ok: false; error: "not_found" | "already_replied" };

/** Stores the host's one reply on a review. */
export function setHostReply(db: Database, reviewId: string, reply: string, now: Date): HostReplyResult {
  const row = db.query("SELECT member_id, event_id, host_reply FROM review WHERE id = ?").get(reviewId) as {
    member_id: string;
    event_id: string;
    host_reply: string | null;
  } | null;
  if (row === null) return { ok: false, error: "not_found" };
  if (row.host_reply !== null) return { ok: false, error: "already_replied" };
  db.query("UPDATE review SET host_reply = ?, host_replied_at = ? WHERE id = ?").run(reply, now.toISOString(), reviewId);
  return { ok: true, memberId: row.member_id, eventId: row.event_id };
}

export interface ModerationRow {
  id: string;
  eventId: string;
  eventTitle: string;
  memberId: string;
  rating: number;
  newcomerFriendly: string;
  body: string | null;
  state: ModerationState;
  hostReply: string | null;
  createdAt: string;
  updatedAt: string;
}

/** The admin's moderation list: newest first, optionally one state. */
export function moderationList(db: Database, state: ModerationState | null, limit = 200): ModerationRow[] {
  return db
    .query(
      `SELECT r.id, r.event_id AS eventId, e.title AS eventTitle, r.member_id AS memberId, r.rating,
              r.newcomer_friendly AS newcomerFriendly, r.body, r.state, r.host_reply AS hostReply,
              r.created_at AS createdAt, r.updated_at AS updatedAt
       FROM review r JOIN event e ON e.id = r.event_id
       WHERE ?1 IS NULL OR r.state = ?1
       ORDER BY r.id DESC LIMIT ?2`,
    )
    .all(state, limit) as ModerationRow[];
}
