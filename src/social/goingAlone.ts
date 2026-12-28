import type { Database } from "bun:sqlite";
import type { GoingAloneResponse } from "@turnout/contract/app/goingAlone";
import { rememberTold } from "./eventChanges.js";
import { goingAloneOpen } from "./model/goingAlone.js";
import type { EventTimes } from "./model/review.js";
import { DEFAULT_TUNABLES, type Tunables } from "./model/tunables.js";

const GOING_ALONE_SQL = `
-- "I'm going alone" on an event. The public sees a count; with tell_host = 1 the host's team sees the first name, through the
-- admin's Coming alone page, from 24 h before the event until it ends. Rows are deleted once the event ends and on erasure.
CREATE TABLE IF NOT EXISTS going_alone (
  member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES event(id) ON DELETE CASCADE,
  tell_host INTEGER NOT NULL DEFAULT 0 CHECK (tell_host IN (0, 1)),
  created_at TEXT NOT NULL,
  PRIMARY KEY (member_id, event_id)
) STRICT, WITHOUT ROWID;
-- The public count and the admin page read by event.
CREATE INDEX IF NOT EXISTS idx_going_alone_event ON going_alone(event_id);
`;

/** Creates the going-alone table. Runs after the social base: the keys point at `member` and `event`. */
export function migrate(db: Database): void {
  db.exec(GOING_ALONE_SQL);
}

const EVENT_TIMES = "SELECT starts_at AS startsAt, ends_at AS endsAt, time_kind AS timeKind FROM";

export type GoingAloneResult = { ok: true } | { ok: false; error: "not_found" | "outside_window" };

/** Marks the member as going alone, or replaces `tellHost` on a repeat. Needs a listed event that has not ended. */
export function setGoingAlone(
  db: Database,
  memberId: string,
  eventId: string,
  tellHost: boolean,
  now: Date,
  t: Pick<Tunables, "review"> = DEFAULT_TUNABLES,
): GoingAloneResult {
  const event = db.query(`${EVENT_TIMES} listable_event WHERE id = ?`).get(eventId) as EventTimes | null;
  if (event === null) return { ok: false, error: "not_found" };
  if (!goingAloneOpen(event, now, t)) return { ok: false, error: "outside_window" };
  rememberTold(db, eventId);
  db.query(
    `INSERT INTO going_alone (member_id, event_id, tell_host, created_at) VALUES (?, ?, ?, ?)
     ON CONFLICT (member_id, event_id) DO UPDATE SET tell_host = excluded.tell_host`,
  ).run(memberId, eventId, tellHost ? 1 : 0, now.toISOString());
  return { ok: true };
}

/** Takes the mark back. Only needs the event to exist; a repeat is fine. False when there is no such event. */
export function clearGoingAlone(db: Database, memberId: string, eventId: string): boolean {
  if (db.query("SELECT 1 FROM event WHERE id = ?").get(eventId) === null) return false;
  db.query("DELETE FROM going_alone WHERE member_id = ? AND event_id = ?").run(memberId, eventId);
  return true;
}

/** The member's mark on a listed event, or null when there is no such listed event. */
export function myGoingAlone(db: Database, memberId: string, eventId: string): GoingAloneResponse | null {
  if (db.query("SELECT 1 FROM listable_event WHERE id = ?").get(eventId) === null) return null;
  const row = db.query("SELECT tell_host FROM going_alone WHERE member_id = ? AND event_id = ?").get(memberId, eventId) as {
    tell_host: number;
  } | null;
  return { goingAlone: row === null ? null : { mine: true, tellHost: row.tell_host === 1 } };
}

/**
 * Deletes every row whose event has ended, so no first name outlives the event (counts for past events are not needed). The
 * ticker runs it. Returns how many rows went.
 */
export function deleteEndedGoingAlone(db: Database, now: Date, t: Pick<Tunables, "review"> = DEFAULT_TUNABLES): number {
  const events = db
    .query(
      `SELECT id, starts_at AS startsAt, ends_at AS endsAt, time_kind AS timeKind FROM event WHERE id IN (SELECT event_id FROM going_alone)`,
    )
    .all() as (EventTimes & { id: string })[];
  const remove = db.query("DELETE FROM going_alone WHERE event_id = ?");
  let removed = 0;
  db.transaction(() => {
    for (const event of events) if (!goingAloneOpen(event, now, t)) removed += remove.run(event.id).changes;
  })();
  return removed;
}

/** Erasure: the member's marks go. Runs inside `eraseMember`'s transaction. */
export function eraseGoingAlone(db: Database, memberId: string): void {
  db.query("DELETE FROM going_alone WHERE member_id = ?").run(memberId);
}
