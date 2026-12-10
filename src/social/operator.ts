import type { Database } from "bun:sqlite";
import { instagramShortcode, instagramShortcodeSchema } from "@turnout/contract/app/reels";
import { ulid } from "../utils/ulid.js";
import { banReason, removeBan } from "./bans.js";
import { eraseMember } from "./deletion.js";
import { getMember } from "./members.js";
import { addReel } from "./reels.js";
import { revokeAllSessions } from "./sessions.js";

/**
 * Every write the operator makes goes through here, and each one leaves an `operator_action` row in the same transaction as the
 * change. The detail holds codes and times, never free text about a person.
 */
export function recordAction(
  db: Database,
  action: {
    action: string;
    subjectType: "member" | "ban" | "reel";
    subjectId: string;
    detail?: Record<string, string | number | null>;
    now: Date;
  },
): void {
  db.query("INSERT INTO operator_action (id, action, subject_type, subject_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    ulid(action.now),
    action.action,
    action.subjectType,
    action.subjectId,
    action.detail === undefined ? null : JSON.stringify(action.detail),
    action.now.toISOString(),
  );
}

export type AccountActionResult = { ok: true } | { ok: false; error: "not_found" | "not_allowed" };

/** Suspends an active or stopped member: they are signed out everywhere (so no device gets a push) and get a 403 until reinstated. */
export function suspendMember(db: Database, memberId: string, now: Date): AccountActionResult {
  return db
    .transaction((): AccountActionResult => {
      const member = getMember(db, memberId);
      if (member === null || member.status === "deleted") return { ok: false, error: "not_found" };
      if (member.status !== "active" && member.status !== "stopped") return { ok: false, error: "not_allowed" };
      db.query("UPDATE member SET status = 'suspended', status_reason = 'operator', updated_at = ? WHERE id = ?").run(
        now.toISOString(),
        memberId,
      );
      revokeAllSessions(db, memberId, now);
      recordAction(db, { action: "member_suspend", subjectType: "member", subjectId: memberId, now });
      return { ok: true };
    })
    .immediate();
}

/**
 * Puts a suspended or stopped member back to active. A stopped member's `downvote_stop` row (from go-together's stop rule) leaves
 * the ban list, so the number can sign in again.
 */
export function reinstateMember(db: Database, pepper: string, memberId: string, now: Date): AccountActionResult {
  return db
    .transaction((): AccountActionResult => {
      const member = getMember(db, memberId);
      if (member === null || member.status === "deleted") return { ok: false, error: "not_found" };
      if (member.status !== "suspended" && member.status !== "stopped") return { ok: false, error: "not_allowed" };
      const phone = member.phone_e164;
      if (phone !== null && banReason(db, pepper, phone) === "downvote_stop") removeBan(db, pepper, phone);
      const at = now.toISOString();
      db.query("UPDATE member SET status = 'active', status_reason = NULL, updated_at = ?1 WHERE id = ?2").run(at, memberId);
      recordAction(db, { action: "member_reinstate", subjectType: "member", subjectId: memberId, now });
      return { ok: true };
    })
    .immediate();
}

export type BanMemberResult = { ok: true; fileKeys: string[] } | { ok: false; error: "not_found" };

/** Bans a member: the number goes on the ban list as `operator` and the account is erased. The caller deletes the returned files after the commit. */
export function banMember(db: Database, pepper: string, memberId: string, now: Date): BanMemberResult {
  return db
    .transaction((): BanMemberResult => {
      const erased = eraseMember(db, memberId, { kind: "ban", pepper, reason: "operator" }, now);
      if (!erased.ok) return erased;
      recordAction(db, { action: "member_ban", subjectType: "member", subjectId: memberId, now });
      return { ok: true, fileKeys: erased.fileKeys };
    })
    .immediate();
}

/**
 * Erases a member's account because they asked the operator to, from the number on the account or after the operator confirmed it
 * with them. It is the member's own deletion done by someone else: no ban row, so the number can sign up again, and the same
 * tombstone. The caller deletes the returned files after the commit.
 */
export function eraseMemberOnRequest(db: Database, memberId: string, now: Date): BanMemberResult {
  return db
    .transaction((): BanMemberResult => {
      const erased = eraseMember(db, memberId, { kind: "request" }, now);
      if (!erased.ok) return erased;
      recordAction(db, { action: "member_erase_request", subjectType: "member", subjectId: memberId, now });
      return { ok: true, fileKeys: erased.fileKeys };
    })
    .immediate();
}

/** Takes a number off the ban list, whatever the reason. The number is hashed inside; the action row holds no number and no hash. */
export function liftBan(db: Database, pepper: string, e164: string, now: Date): { ok: boolean } {
  return db
    .transaction(() => {
      const removed = removeBan(db, pepper, e164);
      if (removed) recordAction(db, { action: "ban_lift", subjectType: "ban", subjectId: "ban_list", now });
      return { ok: removed };
    })
    .immediate();
}

export type AddReelResult = { ok: true; reelId: string } | { ok: false; error: "bad_link" | "not_listable" | "other_show" };

/**
 * Puts an Instagram reel on a show's feed. `link` is the reel's link or its bare shortcode. The show must be listed, so the feed
 * never leads to a show the app cannot open. A reel already in for this show is published again; one on another show is refused.
 */
export function publishReel(db: Database, eventId: string, link: string, now: Date): AddReelResult {
  const shortcode = instagramShortcode(link) ?? (instagramShortcodeSchema.safeParse(link.trim()).success ? link.trim() : null);
  if (shortcode === null) return { ok: false, error: "bad_link" };
  return db
    .transaction((): AddReelResult => {
      if (db.query("SELECT 1 FROM listable_event WHERE id = ?").get(eventId) === null) return { ok: false, error: "not_listable" };
      const existing = db.query("SELECT event_id FROM reel WHERE source = 'instagram' AND shortcode = ?").get(shortcode) as {
        event_id: string;
      } | null;
      if (existing !== null && existing.event_id !== eventId) return { ok: false, error: "other_show" };
      const reelId = addReel(db, eventId, shortcode, now);
      recordAction(db, { action: "reel_publish", subjectType: "reel", subjectId: reelId, detail: { eventId, shortcode }, now });
      return { ok: true, reelId };
    })
    .immediate();
}

/** Takes a reel off the feed. Saves stay, so publishing it again brings them back. False when there is no such reel; a repeat is fine. */
export function unpublishReel(db: Database, reelId: string, now: Date): boolean {
  return db
    .transaction((): boolean => {
      const reel = db.query("SELECT unpublished_at FROM reel WHERE id = ?").get(reelId) as { unpublished_at: string | null } | null;
      if (reel === null) return false;
      if (reel.unpublished_at !== null) return true;
      db.query("UPDATE reel SET unpublished_at = ? WHERE id = ?").run(now.toISOString(), reelId);
      recordAction(db, { action: "reel_unpublish", subjectType: "reel", subjectId: reelId, now });
      return true;
    })
    .immediate();
}
