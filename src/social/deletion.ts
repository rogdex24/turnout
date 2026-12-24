import type { Database } from "bun:sqlite";
import { eraseActivity } from "./activity.js";
import { type BanReason, writeBan } from "./bans.js";
import { addDays } from "./dates.js";
import { eraseGoingAlone } from "./goingAlone.js";
import { getMember } from "./members.js";
import { eraseRsvps } from "./rsvp.js";
import { forgetLocation } from "./stats.js";

/**
 * Why an account is erased. A member's own deletion never touches the ban list. `request` is the same erasure done by the operator
 * for a member who asked in writing without the app: it leaves the ban list alone too, and differs from `self` only in the reason
 * kept on the tombstone. A ban writes one row of `phone_hash` and `reason` (no member id) so the number cannot sign up again.
 */
export type EraseKind =
  | { kind: "self" }
  | { kind: "request" }
  | { kind: "ban"; pepper: string; reason: Extract<BanReason, "report_upheld" | "operator"> };

export type EraseResult = { ok: true; fileKeys: string[] } | { ok: false; error: "not_found" };

/**
 * Erases a member in one transaction. Everything about the person goes: `member_private` (phone, name, gender, photo), devices,
 * sessions, notices and their deliveries, reel saves, event saves and follows, booking answers, going-alone marks, "I'm coming" answers, the last location, attendance and
 * reviews. Booking-link clicks stay with no member. What stays is the `member` row as a tombstone (state `deleted`, which
 * holds nothing personal) and the consent records under the same id: they are the proof of what the person agreed to, and are kept
 * the year the data map says.
 *
 * Returns the file keys that were pointed at (the photo). The caller deletes them after the commit; the nightly sweep removes
 * anything the caller missed.
 */
export function eraseMember(db: Database, memberId: string, how: EraseKind, now: Date): EraseResult {
  return db
    .transaction((): EraseResult => {
      const member = getMember(db, memberId);
      if (member === null || member.state === "deleted") return { ok: false, error: "not_found" };
      const at = now.toISOString();

      const fileKeys: string[] = [];
      const photo = db.query("SELECT photo_key FROM member_private WHERE member_id = ?").get(memberId) as {
        photo_key: string | null;
      } | null;
      if (photo?.photo_key) fileKeys.push(photo.photo_key);

      if (how.kind === "ban" && member.phone !== null) writeBan(db, how.pepper, member.phone, how.reason, now);

      // Devices go with their session, and deliveries with their notice and their device (cascade).
      db.query("DELETE FROM auth_session WHERE member_id = ?").run(memberId);
      db.query("DELETE FROM notice WHERE member_id = ?").run(memberId);
      db.query("DELETE FROM reel_save WHERE member_id = ?").run(memberId);
      // The member row is kept as a tombstone, so cascades from member never fire: activity rows are cleared here.
      eraseActivity(db, memberId);
      eraseGoingAlone(db, memberId);
      eraseRsvps(db, memberId);
      forgetLocation(db, memberId);
      db.query("DELETE FROM member_private WHERE member_id = ?").run(memberId);
      // Reviews and attendance too, for the same reason.
      db.query("DELETE FROM review WHERE member_id = ?").run(memberId);
      db.query("DELETE FROM attendance WHERE member_id = ?").run(memberId);

      db.query("UPDATE member SET state = 'deleted', state_reason = ?, deleted_at = ? WHERE id = ?").run(how.kind, at, memberId);
      return { ok: true, fileKeys };
    })
    .immediate();
}

/**
 * The privacy notice promises the consent record of an erased account stays one year, then goes. Deletes the consent rows of
 * tombstones erased more than `retentionDays` ago; a live member's rows are never touched. The housekeeping pass calls it.
 */
export function purgeErasedConsent(db: Database, now: Date, retentionDays = 365): number {
  const cutoff = addDays(now, -retentionDays).toISOString();
  return db
    .query("DELETE FROM consent_record WHERE member_id IN (SELECT id FROM member WHERE state = 'deleted' AND deleted_at < ?)")
    .run(cutoff).changes;
}
