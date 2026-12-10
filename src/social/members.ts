import type { Database } from "bun:sqlite";
import { ulid } from "../utils/ulid.js";
import type { MEMBER_STATES } from "./schema.js";

export type MemberState = (typeof MEMBER_STATES)[number];

/** The tombstone row plus the phone from `member_private`, which is null once the account is erased. */
export interface MemberRow {
  id: string;
  state: MemberState;
  state_reason: string | null;
  created_at: string;
  deleted_at: string | null;
  phone: string | null;
}

const SELECT_MEMBER = "SELECT m.*, p.phone FROM member m LEFT JOIN member_private p ON p.member_id = m.id";

export function getMember(db: Database, id: string): MemberRow | null {
  return db.query(`${SELECT_MEMBER} WHERE m.id = ?`).get(id) as MemberRow | null;
}

export function getMemberByPhone(db: Database, phone: string): MemberRow | null {
  return db.query(`${SELECT_MEMBER} WHERE p.phone = ?`).get(phone) as MemberRow | null;
}

/**
 * A new member with its private row. The caller has just proved the phone with a code. `stopped` makes the account start as
 * `stopped` (the number is on the ban list for `downvote_stop`), so it can sign in and browse but is never put in a group.
 */
export function createMember(db: Database, phone: string, now: Date, stopped = false): MemberRow {
  const id = ulid(now);
  db.transaction(() => {
    db.query("INSERT INTO member (id, state, state_reason, created_at) VALUES (?, ?, ?, ?)").run(
      id,
      stopped ? "stopped" : "active",
      stopped ? "downvote_stop" : null,
      now.toISOString(),
    );
    db.query("INSERT INTO member_private (member_id, phone) VALUES (?, ?)").run(id, phone);
  })();
  return getMember(db, id) as MemberRow;
}

export interface ConsentRow {
  notice_version: string;
  given_at: string;
}

/** Records that the member agreed to this notice version. Once per version: asking again returns the first record. */
export function recordConsent(db: Database, memberId: string, noticeVersion: string, now: Date): ConsentRow {
  db.query("INSERT OR IGNORE INTO consent_record (id, member_id, notice_version, purpose, given_at) VALUES (?, ?, ?, 'service', ?)").run(
    ulid(now),
    memberId,
    noticeVersion,
    now.toISOString(),
  );
  return db
    .query("SELECT notice_version, given_at FROM consent_record WHERE member_id = ? AND notice_version = ? AND purpose = 'service'")
    .get(memberId, noticeVersion) as ConsentRow;
}

/** The newest agreement still in force, or null when the member has none. */
export function latestConsent(db: Database, memberId: string): ConsentRow | null {
  return db
    .query(
      "SELECT notice_version, given_at FROM consent_record WHERE member_id = ? AND purpose = 'service' AND withdrawn_at IS NULL ORDER BY given_at DESC, id DESC LIMIT 1",
    )
    .get(memberId) as ConsentRow | null;
}
