import type { Database } from "bun:sqlite";
import type { RsvpRequest, RsvpResponse } from "@turnout/contract/app/rsvp";
import { hostApp } from "@turnout/contract/hostLink";
import { setEventSaved } from "./activity.js";
import { DEFAULT_TUNABLES, type Tunables } from "./model/tunables.js";

const RSVP_SQL = `
-- "I'm coming" to an event whose host has no booking page. Our own list: the host has not confirmed anything. shared_at is when the
-- member agreed that the host may have their first name, number and Instagram name; null means nothing goes to the host. host_id and
-- day (in Hyderabad) are the event's when they answered, and an agreement counts only while the event keeps both. passed_at is when
-- the operator first handed those details over. left_at is set when a member comes off the list after that: the row stays so the
-- app never forgets that the host has their details. The Instagram name goes once the event starts, the rest on erasure.
CREATE TABLE IF NOT EXISTS rsvp (
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES event(id) ON DELETE CASCADE,
  instagram TEXT,
  created_at TEXT NOT NULL,
  host_id TEXT,
  day TEXT NOT NULL,
  shared_at TEXT,
  passed_at TEXT,
  left_at TEXT,
  PRIMARY KEY (member_id, event_id),
  CHECK (instagram IS NULL OR shared_at IS NOT NULL),
  CHECK (left_at IS NULL OR (passed_at IS NOT NULL AND shared_at IS NULL))
) STRICT, WITHOUT ROWID;
-- The admin's list and the hand-over read by event.
CREATE INDEX IF NOT EXISTS idx_rsvp_event ON rsvp(event_id);
`;

/** Creates the rsvp table. Runs after the social base: the keys point at `member` and `event`. */
export function migrate(db: Database): void {
  db.exec(RSVP_SQL);
}

const istDay = (instant: string) => `date(${instant}, '+330 minutes')`;

/** The member agreed that this host may have their details for this day. Needs the rsvp as `r` and its event as `e`. */
export const AGREED_SQL = `(r.shared_at IS NOT NULL AND r.host_id IS e.organiser_id AND r.day = ${istDay("e.starts_at")})`;

/**
 * The event's host already has the details. A host the event had before does not count. Same scope.
 * shortcut: the row holds one hand-over, so an event moved to another host, answered there and moved back forgets the first; keep a
 * row per hand-over if hosts start to change often.
 */
export const PASSED_SQL = "(r.passed_at IS NOT NULL AND r.host_id IS e.organiser_id)";

export type RsvpResult = { ok: true } | { ok: false; error: "not_found" | "has_booking_page" | "outside_window" };

/**
 * Puts the member on the event's list, or replaces their choice on a repeat. Needs a listed event that has no booking page and has
 * not started. The event is saved too, so the reminder that saved events get covers it.
 * shortcut: the request does not say which host the form named, so an answer given while the operator changes the host counts for the
 * new one; send the organiser id with the answer if hosts start to change often.
 */
export function setRsvp(
  db: Database,
  memberId: string,
  eventId: string,
  { share, instagram }: RsvpRequest,
  now: Date,
  t: Tunables = DEFAULT_TUNABLES,
): RsvpResult {
  return db
    .transaction((): RsvpResult => {
      const event = db.query("SELECT starts_at AS startsAt, booking_url AS link FROM listable_event WHERE id = ?").get(eventId) as {
        startsAt: string;
        link: string | null;
      } | null;
      if (event === null) return { ok: false, error: "not_found" };
      if (hostApp(event.link) === null) return { ok: false, error: "has_booking_page" };
      const at = now.toISOString();
      if (event.startsAt <= at) return { ok: false, error: "outside_window" };
      db.query(
        `INSERT INTO rsvp (member_id, event_id, instagram, created_at, host_id, day, shared_at)
         SELECT ?1, id, ?3, ?4, organiser_id, ${istDay("starts_at")}, ?5 FROM event WHERE id = ?2
         ON CONFLICT (member_id, event_id) DO UPDATE SET instagram = excluded.instagram, host_id = excluded.host_id, day = excluded.day,
           shared_at = excluded.shared_at, passed_at = CASE WHEN rsvp.host_id IS excluded.host_id THEN rsvp.passed_at END, left_at = NULL`,
      ).run(memberId, eventId, share ? (instagram ?? null) : null, at, share ? at : null);
      setEventSaved(db, memberId, eventId, true, now, t);
      return { ok: true };
    })
    .immediate();
}

/**
 * Takes the member off the list. An answer the host never got is deleted; after a hand-over only the fact of it stays. Only needs the
 * event to exist; a repeat is fine. False when there is no such event.
 */
export function clearRsvp(db: Database, memberId: string, eventId: string, now: Date): boolean {
  return db
    .transaction(() => {
      if (db.query("SELECT 1 FROM event WHERE id = ?").get(eventId) === null) return false;
      db.query("DELETE FROM rsvp WHERE member_id = ? AND event_id = ? AND passed_at IS NULL").run(memberId, eventId);
      db.query(
        "UPDATE rsvp SET left_at = ?, shared_at = NULL, instagram = NULL WHERE member_id = ? AND event_id = ? AND left_at IS NULL",
      ).run(now.toISOString(), memberId, eventId);
      return true;
    })
    .immediate();
}

/** The member's own answer on a listed event, or null when there is no such listed event. */
export function myRsvp(db: Database, memberId: string, eventId: string): RsvpResponse | null {
  if (db.query("SELECT 1 FROM listable_event WHERE id = ?").get(eventId) === null) return null;
  const row = db
    .query(
      `SELECT r.instagram, ${AGREED_SQL} AS shared, ${PASSED_SQL} AS passed FROM rsvp r JOIN event e ON e.id = r.event_id
       WHERE r.member_id = ? AND r.event_id = ? AND r.left_at IS NULL`,
    )
    .get(memberId, eventId) as { instagram: string | null; shared: number; passed: number } | null;
  return { rsvp: row === null ? null : { shared: row.shared === 1, instagram: row.instagram, passed: row.passed === 1 } };
}

/**
 * Forgets the Instagram names given for events that have started: they were for that host and that event. The answer itself stays as
 * a count. The ticker runs it. Returns how many names went.
 */
export function clearStartedRsvpDetails(db: Database, now: Date): number {
  return db
    .query("UPDATE rsvp SET instagram = NULL WHERE instagram IS NOT NULL AND event_id IN (SELECT id FROM event WHERE starts_at <= ?)")
    .run(now.toISOString()).changes;
}

export interface RsvpGuest {
  firstName: string | null;
  phone: string;
  instagram: string | null;
}

/**
 * The people who agreed that this event's host may have their details, in the order they answered. Null unless the event is listed,
 * has no booking page and has not started: only then does the app show the member their answer and let them take it back. Marks each
 * as passed on. `operator.ts` calls it, so every hand-over leaves an action row.
 */
export function takeRsvpGuests(db: Database, eventId: string, now: Date): RsvpGuest[] | null {
  const at = now.toISOString();
  const event = db.query("SELECT booking_url AS link FROM listable_event WHERE id = ? AND starts_at > ?").get(eventId, at) as {
    link: string | null;
  } | null;
  if (event === null || hostApp(event.link) === null) return null;
  const agreed = `FROM rsvp r JOIN event e ON e.id = r.event_id JOIN member m ON m.id = r.member_id AND m.state = 'active'
    JOIN member_private p ON p.member_id = r.member_id WHERE r.event_id = ?1 AND ${AGREED_SQL}`;
  db.query(`UPDATE rsvp SET passed_at = ?2 WHERE event_id = ?1 AND passed_at IS NULL AND member_id IN (SELECT r.member_id ${agreed})`).run(
    eventId,
    at,
  );
  return db
    .query(`SELECT p.first_name AS firstName, p.phone, r.instagram ${agreed} ORDER BY r.created_at, r.member_id`)
    .all(eventId) as RsvpGuest[];
}

/** Erasure: the member's answers go. Runs inside `eraseMember`'s transaction. */
export function eraseRsvps(db: Database, memberId: string): void {
  db.query("DELETE FROM rsvp WHERE member_id = ?").run(memberId);
}
