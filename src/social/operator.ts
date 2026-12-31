import type { Database } from "bun:sqlite";
import { instagramShortcode, instagramShortcodeSchema } from "@turnout/contract/app/reels";
import { HAS_LIVE_LISTING_SQL, toComeBinds, toComeSql } from "../catalog/listability.js";
import { ulid } from "../utils/ulid.js";
import { banReason, removeBan } from "./bans.js";
import { eraseMember } from "./deletion.js";
import { countPlanners, rememberTold } from "./eventChanges.js";
import { getMember } from "./members.js";
import { type EventTimes, eventEndsAt } from "./model/review.js";
import { DEFAULT_TUNABLES, type Tunables } from "./model/tunables.js";
import { addNotice } from "./notices.js";
import { addReel } from "./reels.js";
import { type HostReplyResult, type ModerationState, setHostReply, setReviewState } from "./reviews.js";
import { type RsvpGuest, takeRsvpGuests } from "./rsvp.js";
import { revokeAllSessions } from "./sessions.js";

/**
 * Every write the operator makes goes through here, and each one leaves an `operator_action` row in the same transaction as the
 * change. The detail holds codes and times, never free text about a person.
 */
export function recordAction(
  db: Database,
  action: {
    action: string;
    subjectKind: "member" | "ban" | "reel" | "review" | "event" | "edition" | "place";
    subjectId: string;
    detail?: Record<string, string | number | null>;
    now: Date;
  },
): void {
  db.query("INSERT INTO operator_action (id, action, subject_kind, subject_id, detail, created_at) VALUES (?, ?, ?, ?, ?, ?)").run(
    ulid(action.now),
    action.action,
    action.subjectKind,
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
      if (member === null || member.state === "deleted") return { ok: false, error: "not_found" };
      if (member.state !== "active" && member.state !== "stopped") return { ok: false, error: "not_allowed" };
      db.query("UPDATE member SET state = 'suspended', state_reason = 'operator' WHERE id = ?").run(memberId);
      revokeAllSessions(db, memberId, now);
      recordAction(db, { action: "member_suspend", subjectKind: "member", subjectId: memberId, now });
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
      if (member === null || member.state === "deleted") return { ok: false, error: "not_found" };
      if (member.state !== "suspended" && member.state !== "stopped") return { ok: false, error: "not_allowed" };
      const phone = member.phone;
      if (phone !== null && banReason(db, pepper, phone) === "downvote_stop") removeBan(db, pepper, phone);
      db.query("UPDATE member SET state = 'active', state_reason = NULL WHERE id = ?").run(memberId);
      recordAction(db, { action: "member_reinstate", subjectKind: "member", subjectId: memberId, now });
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
      recordAction(db, { action: "member_ban", subjectKind: "member", subjectId: memberId, now });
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
      recordAction(db, { action: "member_erase_request", subjectKind: "member", subjectId: memberId, now });
      return { ok: true, fileKeys: erased.fileKeys };
    })
    .immediate();
}

/** Takes a number off the ban list, whatever the reason. The number is hashed inside; the action row holds no number and no hash. */
export function liftBan(db: Database, pepper: string, e164: string, now: Date): { ok: boolean } {
  return db
    .transaction(() => {
      const removed = removeBan(db, pepper, e164);
      if (removed) recordAction(db, { action: "ban_lift", subjectKind: "ban", subjectId: "ban", now });
      return { ok: removed };
    })
    .immediate();
}

export type AddReelResult = { ok: true; reelId: string } | { ok: false; error: "bad_link" | "not_listable" | "other_show" };

/**
 * Puts an Instagram reel on a show's feed. `link` is the reel's link or its bare shortcode. The show must be listed and still
 * to come, or the reel would never be on the feed. A reel already in for this show is published again; one on another show is refused.
 */
export function publishReel(db: Database, eventId: string, link: string, now: Date): AddReelResult {
  const shortcode = instagramShortcode(link) ?? (instagramShortcodeSchema.safeParse(link.trim()).success ? link.trim() : null);
  if (shortcode === null) return { ok: false, error: "bad_link" };
  return db
    .transaction((): AddReelResult => {
      const show = db.query(`SELECT 1 FROM listable_event e WHERE e.id = ?3 AND ${toComeSql("e.")}`).get(...toComeBinds(now), eventId);
      if (show === null) return { ok: false, error: "not_listable" };
      const existing = db
        .query(
          `SELECT COALESCE(e.merged_into, e.id) AS event_id FROM reel r JOIN event e ON e.id = r.event_id
           WHERE r.source = 'instagram' AND r.shortcode = ?`,
        )
        .get(shortcode) as { event_id: string } | null;
      if (existing !== null && existing.event_id !== eventId) return { ok: false, error: "other_show" };
      const reelId = addReel(db, eventId, shortcode, now);
      recordAction(db, { action: "reel_publish", subjectKind: "reel", subjectId: reelId, detail: { eventId, shortcode }, now });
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
      recordAction(db, { action: "reel_unpublish", subjectKind: "reel", subjectId: reelId, now });
      return true;
    })
    .immediate();
}

/** Hide, remove or restore a review. False when there is no such review; setting the state it already has writes nothing. */
export function moderateReview(db: Database, reviewId: string, state: ModerationState, now: Date): boolean {
  return db
    .transaction((): boolean => {
      const previous = setReviewState(db, reviewId, state);
      if (previous === null) return false;
      if (previous !== state)
        recordAction(db, { action: `review_${state}`, subjectKind: "review", subjectId: reviewId, detail: { from: previous }, now });
      return true;
    })
    .immediate();
}

/**
 * Stores the host's reply on a review, as the host gave it to the operator (organiser accounts come later), and tells the
 * reviewer with a host_reply notice. A review takes one reply.
 */
export function replyToReview(db: Database, reviewId: string, reply: string, now: Date): HostReplyResult {
  return db
    .transaction((): HostReplyResult => {
      const result = setHostReply(db, reviewId, reply, now);
      if (!result.ok) return result;
      addNotice(db, {
        memberId: result.memberId,
        kind: "host_reply",
        planId: null,
        groupId: null,
        eventId: result.eventId,
        dedupeKey: `host_reply:${reviewId}`,
        now,
      });
      recordAction(db, { action: "review_host_reply", subjectKind: "review", subjectId: reviewId, now });
      return result;
    })
    .immediate();
}

/**
 * Hands an event's "I'm coming" list to the operator for its host: the first name, number and Instagram name of each member who
 * agreed to that, and nobody else. The action row says how many, never who. Null when the list is closed (see `takeRsvpGuests`).
 */
export function passRsvpsToHost(db: Database, eventId: string, now: Date): RsvpGuest[] | null {
  return db
    .transaction((): RsvpGuest[] | null => {
      const guests = takeRsvpGuests(db, eventId, now);
      if (guests !== null && guests.length > 0) {
        recordAction(db, { action: "rsvp_pass", subjectKind: "event", subjectId: eventId, detail: { guests: guests.length }, now });
      }
      return guests;
    })
    .immediate();
}

export type CallOffResult = { ok: true; members: number } | { ok: false; error: "not_found" | "not_allowed" };

/**
 * Calls an event off, a listed one or one the operator added, also when its site has dropped it already. Sync leaves it alone until it
 * is undone, and the ticker tells every member who planned to go once it has stood for a few minutes, so a slip can be undone unseen.
 * Not for an event that is over.
 */
export function callOffEvent(db: Database, eventId: string, now: Date, t: Pick<Tunables, "review"> = DEFAULT_TUNABLES): CallOffResult {
  return db
    .transaction((): CallOffResult => {
      const event = db
        .query("SELECT state, starts_at AS startsAt, ends_at AS endsAt, time_kind AS timeKind FROM event WHERE id = ?")
        .get(eventId) as (EventTimes & { state: string }) | null;
      if (event === null) return { ok: false, error: "not_found" };
      if ((event.state !== "active" && event.state !== "delisted") || now.getTime() >= eventEndsAt(event, t).getTime()) {
        return { ok: false, error: "not_allowed" };
      }
      // A delisted event has no primary listing, and its page reads the venue's name and the source from it.
      db.query(
        `UPDATE listing SET is_primary = 1 WHERE id = (SELECT id FROM listing WHERE event_id = ?1 ORDER BY last_seen_at DESC, id LIMIT 1)
           AND NOT EXISTS (SELECT 1 FROM listing WHERE event_id = ?1 AND is_primary = 1)`,
      ).run(eventId);
      rememberTold(db, eventId);
      const members = countPlanners(db, eventId, now);
      db.query("UPDATE event SET state = 'cancelled', merged_into = NULL, updated_at = ? WHERE id = ?").run(now.toISOString(), eventId);
      recordAction(db, { action: "event_call_off", subjectKind: "event", subjectId: eventId, detail: { members }, now });
      return { ok: true, members };
    })
    .immediate();
}

/** Undoes it: the event is listed again while a site still lists it, else it is delisted as any other. */
export function undoCallOff(db: Database, eventId: string, now: Date): AccountActionResult {
  return db
    .transaction((): AccountActionResult => {
      const event = db.query("SELECT state FROM event WHERE id = ?").get(eventId) as { state: string } | null;
      if (event === null) return { ok: false, error: "not_found" };
      if (event.state !== "cancelled") return { ok: false, error: "not_allowed" };
      db.query(
        `UPDATE event SET state = CASE WHEN ${HAS_LIVE_LISTING_SQL} THEN 'active' ELSE 'delisted' END, updated_at = ? WHERE id = ?`,
      ).run(now.toISOString(), eventId);
      recordAction(db, { action: "event_call_off_undo", subjectKind: "event", subjectId: eventId, now });
      return { ok: true };
    })
    .immediate();
}
