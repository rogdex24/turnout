import type { Database } from "bun:sqlite";
import { createHash } from "node:crypto";
import type { HandleKind, HandleRejectReason } from "@turnout/contract/profile";
import { istCalendarDate } from "../utils/time.js";

export interface HandleRow {
  member_id: string;
  kind: HandleKind;
  handle: string;
  status: "pending" | "approved" | "rejected";
  reject_reason: HandleRejectReason | null;
  submitted_at: string;
  reviewed_at: string | null;
  reviewed_by: string | null;
  submissions_today: number;
  submissions_day: string;
  updated_at: string;
}

export function getHandle(db: Database, memberId: string): HandleRow | null {
  return db.query("SELECT * FROM social_handle WHERE member_id = ?").get(memberId) as HandleRow | null;
}

/**
 * Saves a handle for review: the state becomes `pending`, whatever it was. `limit` submits are allowed per IST day; the call
 * returns false when that many have been made today (nothing is changed then).
 */
export function submitHandle(db: Database, memberId: string, kind: HandleKind, handle: string, now: Date, limit: number): boolean {
  const day = istCalendarDate(now);
  const at = now.toISOString();
  return db
    .transaction(() => {
      const row = getHandle(db, memberId);
      if (row === null) {
        db.query(
          "INSERT INTO social_handle (member_id, kind, handle, status, submitted_at, submissions_today, submissions_day, updated_at) VALUES (?, ?, ?, 'pending', ?, 1, ?, ?)",
        ).run(memberId, kind, handle, at, day, at);
        return true;
      }
      const today = row.submissions_day === day ? row.submissions_today : 0;
      if (today >= limit) return false;
      db.query(
        `UPDATE social_handle SET kind = ?, handle = ?, status = 'pending', reject_reason = NULL, submitted_at = ?, reviewed_at = NULL, reviewed_by = NULL,
         submissions_today = ?, submissions_day = ?, updated_at = ? WHERE member_id = ?`,
      ).run(kind, handle, at, today + 1, day, at, memberId);
      return true;
    })
    .immediate();
}

/** A new photo means the reviewer has to look at the handle again: an approved handle goes back to `pending`. */
export function resetApprovedHandle(db: Database, memberId: string, now: Date): boolean {
  const at = now.toISOString();
  return (
    db
      .query(
        "UPDATE social_handle SET status = 'pending', reviewed_at = NULL, reviewed_by = NULL, submitted_at = ?, updated_at = ? WHERE member_id = ? AND status = 'approved'",
      )
      .run(at, at, memberId).changes > 0
  );
}

/**
 * True while the member is in a group that has not met yet (confirmed, locked or live), when the handle may not change. The
 * member's place in it is a `group_member` row with no `left_at`.
 */
export function isInLockedGroup(db: Database, memberId: string): boolean {
  return (
    db
      .query(
        `SELECT 1 FROM group_member gm JOIN show_group g ON g.id = gm.group_id
         WHERE gm.member_id = ? AND gm.left_at IS NULL AND g.state IN ('confirmed', 'locked', 'live') LIMIT 1`,
      )
      .get(memberId) !== null
  );
}

/**
 * A digest of what the operator reviews: the handle, when it was sent, and the photo beside it. Any change to one gives a new
 * value, so an answer can be bound to what the operator actually saw.
 */
export function handleRevision(h: { kind: string; handle: string; submittedAt: string; photoKey: string | null }): string {
  return createHash("sha256")
    .update([h.kind, h.handle, h.submittedAt, h.photoKey ?? ""].join("\n"))
    .digest("base64url")
    .slice(0, 22);
}

/** The member's handle revision as stored now, or null without a handle. */
export function currentHandleRevision(db: Database, memberId: string): string | null {
  const row = db
    .query(
      "SELECT h.kind, h.handle, h.submitted_at AS submittedAt, p.photo_key AS photoKey FROM social_handle h LEFT JOIN profile p ON p.member_id = h.member_id WHERE h.member_id = ?",
    )
    .get(memberId) as { kind: string; handle: string; submittedAt: string; photoKey: string | null } | null;
  return row === null ? null : handleRevision(row);
}
