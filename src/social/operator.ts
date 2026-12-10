import type { Database } from "bun:sqlite";
import { instagramShortcode, instagramShortcodeSchema } from "@turnout/contract/app/reels";
import type { HandleRejectReason } from "@turnout/contract/profile";
import type { TicketRejectReason } from "@turnout/contract/ticket";
import { ulid } from "../utils/ulid.js";
import { banReason, removeBan } from "./bans.js";
import { eraseMember } from "./deletion.js";
import { REINSTATE_ACTION } from "./feedback.js";
import { type GroupRow, getGroup, runGroupingPass } from "./groups.js";
import { currentHandleRevision, getHandle } from "./handles.js";
import { getMember } from "./members.js";
import { joinUntil } from "./model/eligibility.js";
import { meetAt } from "./model/schedule.js";
import { DEFAULT_TUNABLES, type Tunables } from "./model/tunables.js";
import { addNotice } from "./notices.js";
import { createPlan, movePlan, type PlanRow } from "./plans.js";
import { addReel } from "./reels.js";
import { getReport, type ReportRow, removeFromGroups } from "./reports.js";
import { SAME_SHOW_SQL } from "./shows.js";
import { latestTicket, type ReviewResult, reviewTicket } from "./tickets.js";

/**
 * Every write the operator makes goes through here, and each one leaves an `operator_action` row in the same transaction as the
 * change. The detail holds codes and times, never free text about a person.
 */
export function recordAction(
  db: Database,
  action: {
    action: string;
    subjectType: "ticket" | "event" | "group" | "member" | "report" | "ban" | "reel";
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

const OPERATOR = "operator";

export function approveTicket(db: Database, ticketId: string, now: Date, t: Tunables = DEFAULT_TUNABLES): ReviewResult {
  return db
    .transaction((): ReviewResult => {
      const result = reviewTicket(db, { ticketId, decision: { kind: "approve" }, reviewer: OPERATOR, now }, t);
      if (result.ok) recordAction(db, { action: "ticket_approve", subjectType: "ticket", subjectId: ticketId, now });
      return result;
    })
    .immediate();
}

export function rejectTicket(
  db: Database,
  ticketId: string,
  reason: TicketRejectReason,
  now: Date,
  t: Tunables = DEFAULT_TUNABLES,
): ReviewResult {
  return db
    .transaction((): ReviewResult => {
      const result = reviewTicket(db, { ticketId, decision: { kind: "reject", reason }, reviewer: OPERATOR, now }, t);
      if (result.ok) recordAction(db, { action: "ticket_reject", subjectType: "ticket", subjectId: ticketId, detail: { reason }, now });
      return result;
    })
    .immediate();
}

export type StartTimeResult = { ok: true; startsAt: string } | { ok: false; error: "not_found" | "too_late" | "group_locked" };

/**
 * Sets the show's start time (it also makes a date-only show timed). The plans and the groups that have not locked take the new time
 * with it, and so do their meet times. It is refused when the new T-24h has already passed, and once any group for the show has locked.
 */
export function setStartTime(db: Database, eventId: string, startsAt: string, now: Date, t: Tunables = DEFAULT_TUNABLES): StartTimeResult {
  return db
    .transaction((): StartTimeResult => {
      const event = db.query("SELECT id FROM event WHERE id = ? AND status != 'delisted'").get(eventId);
      if (event === null) return { ok: false, error: "not_found" };
      const at = new Date(startsAt).toISOString();
      if (now.getTime() >= Date.parse(joinUntil(at, t))) return { ok: false, error: "too_late" };
      // Every listing of the show: plans and groups made on another one take the same time.
      if (
        db
          .query(`SELECT 1 FROM show_group WHERE event_id IN (${SAME_SHOW_SQL}) AND state IN ('locked', 'live', 'done') LIMIT 1`)
          .get(eventId) !== null
      ) {
        return { ok: false, error: "group_locked" };
      }
      const nowIso = now.toISOString();
      db.query(
        `INSERT INTO start_override (event_id, starts_at, set_by, set_at) VALUES (?, ?, ?, ?)
         ON CONFLICT(event_id) DO UPDATE SET starts_at = excluded.starts_at, set_by = excluded.set_by, set_at = excluded.set_at`,
      ).run(eventId, at, OPERATOR, nowIso);
      db.query(
        `UPDATE plan SET show_starts_at = ?2, updated_at = ?3 WHERE event_id IN (${SAME_SHOW_SQL})
           AND state IN ('needs_ticket', 'checking_ticket', 'ticket_rejected', 'finding_group', 'group_confirmed')`,
      ).run(eventId, at, nowIso);
      db.query(
        `UPDATE show_group SET starts_at = ?2, meet_at = ?3, updated_at = ?4 WHERE event_id IN (${SAME_SHOW_SQL}) AND state = 'confirmed'`,
      ).run(eventId, at, meetAt(at, t), nowIso);
      recordAction(db, { action: "set_start_time", subjectType: "event", subjectId: eventId, detail: { startsAt: at }, now });
      return { ok: true, startsAt: at };
    })
    .immediate();
}

export interface CafeInput {
  name: string;
  address: string | null;
  lat: number | null;
  lng: number | null;
}

export type CafeResult = { ok: true; group: GroupRow } | { ok: false; error: "not_found" | "group_closed" };

/** Names where a group meets. Only a group that has not met yet takes one. */
export function setCafe(db: Database, groupId: string, cafe: CafeInput, now: Date): CafeResult {
  return db
    .transaction((): CafeResult => {
      const group = getGroup(db, groupId);
      if (group === null) return { ok: false, error: "not_found" };
      if (group.state !== "confirmed" && group.state !== "locked" && group.state !== "live") return { ok: false, error: "group_closed" };
      db.query("UPDATE show_group SET cafe_name = ?, cafe_address = ?, cafe_lat = ?, cafe_lng = ?, updated_at = ? WHERE id = ?").run(
        cafe.name,
        cafe.address,
        cafe.lat,
        cafe.lng,
        now.toISOString(),
        groupId,
      );
      recordAction(db, { action: "set_cafe", subjectType: "group", subjectId: groupId, now });
      return { ok: true, group: getGroup(db, groupId) as GroupRow };
    })
    .immediate();
}

export type HandleReviewResult = { ok: true } | { ok: false; error: "not_found" | "not_pending" | "changed" };

/** False when the operator answered a revision that is no longer the stored one. No revision means no check (fixtures, scripts). */
const sameRevision = (db: Database, memberId: string, revision: string | undefined): boolean =>
  revision === undefined || currentHandleRevision(db, memberId) === revision;

/** The shows this member is waiting on, for the grouping pass an approval triggers. */
const waitingShows = (db: Database, memberId: string): string[] =>
  (
    db.query("SELECT DISTINCT event_id FROM plan WHERE member_id = ? AND state = 'finding_group'").all(memberId) as { event_id: string }[]
  ).map((r) => r.event_id);

/**
 * Approves a pending handle. With `revision` (from `handleRevision`) it approves only the handle and photo the operator saw.
 * The member's waiting plans get a grouping pass at once, so an approval can place them without a wait for the ticker.
 */
export function approveHandle(
  db: Database,
  memberId: string,
  now: Date,
  t: Tunables = DEFAULT_TUNABLES,
  revision?: string,
): HandleReviewResult {
  return db
    .transaction((): HandleReviewResult => {
      if (getHandle(db, memberId) === null) return { ok: false, error: "not_found" };
      if (!sameRevision(db, memberId, revision)) return { ok: false, error: "changed" };
      const at = now.toISOString();
      const changed = db
        .query(
          "UPDATE social_handle SET status = 'approved', reject_reason = NULL, reviewed_at = ?, reviewed_by = ?, updated_at = ? WHERE member_id = ? AND status = 'pending'",
        )
        .run(at, OPERATOR, at, memberId).changes;
      if (changed !== 1) return { ok: false, error: "not_pending" };
      recordAction(db, { action: "handle_approve", subjectType: "member", subjectId: memberId, now });
      for (const eventId of waitingShows(db, memberId)) runGroupingPass(db, eventId, now, t);
      return { ok: true };
    })
    .immediate();
}

/** Rejects a pending handle with a fixed reason (bound to `revision` as for an approval). The member gets a notice and fixes the handle; the reason stays on their record. */
export function rejectHandle(
  db: Database,
  memberId: string,
  reason: HandleRejectReason,
  now: Date,
  t: Tunables = DEFAULT_TUNABLES,
  revision?: string,
): HandleReviewResult {
  return db
    .transaction((): HandleReviewResult => {
      const handle = getHandle(db, memberId);
      if (handle === null) return { ok: false, error: "not_found" };
      if (!sameRevision(db, memberId, revision)) return { ok: false, error: "changed" };
      const at = now.toISOString();
      const changed = db
        .query(
          "UPDATE social_handle SET status = 'rejected', reject_reason = ?, reviewed_at = ?, reviewed_by = ?, updated_at = ? WHERE member_id = ? AND status = 'pending'",
        )
        .run(reason, at, OPERATOR, at, memberId).changes;
      if (changed !== 1) return { ok: false, error: "not_pending" };
      recordAction(db, { action: "handle_reject", subjectType: "member", subjectId: memberId, detail: { reason }, now });
      addNotice(
        db,
        {
          memberId,
          kind: "handle_rejected",
          planId: null,
          groupId: null,
          dedupeKey: `handle_rejected:${memberId}:${handle.submitted_at}`,
          now,
        },
        t,
      );
      return { ok: true };
    })
    .immediate();
}

/** Raised when a rule the operator's own tools must keep would be broken. Nothing was written. */
export class OperatorRuleError extends Error {
  constructor(
    readonly code: "contact_required",
    message: string,
  ) {
    super(message);
    this.name = "OperatorRuleError";
  }
}

export type ReportActionResult = { ok: true } | { ok: false; error: "not_found" | "already_closed" };

/**
 * Records that the operator has been in touch with the person who made the report. A report by a woman about a man cannot be
 * closed until this is done. A second call changes nothing and writes no second action.
 */
export function markContacted(db: Database, reportId: string, now: Date): ReportActionResult {
  return db
    .transaction((): ReportActionResult => {
      const report = getReport(db, reportId);
      if (report === null) return { ok: false, error: "not_found" };
      if (report.status === "closed") return { ok: false, error: "already_closed" };
      const changed = db
        .query("UPDATE report SET contacted_reporter_at = ? WHERE id = ? AND contacted_reporter_at IS NULL")
        .run(now.toISOString(), reportId).changes;
      if (changed > 0) recordAction(db, { action: "report_contacted", subjectType: "report", subjectId: reportId, now });
      return { ok: true };
    })
    .immediate();
}

export type CloseReportResult = { ok: true; fileKeys: string[] } | { ok: false; error: "not_found" | "already_closed" };

/**
 * Closes a report. A report by a woman about a man is refused (throws `OperatorRuleError`) until the reporter has been contacted,
 * unless the reporter has erased their account: there is nobody left to contact.
 *
 * Upheld: the number goes on the ban list as `report_upheld` and the account is erased in the same transaction; the returned file
 * keys are for the caller to delete after the commit. Dismissed: the account goes back to what it was before the report, but only
 * when no other report about the same person is still open; plans that were withdrawn stay withdrawn. The note is kept on the
 * report; the action row holds the outcome code only.
 */
export function closeReport(
  db: Database,
  pepper: string,
  reportId: string,
  outcome: "upheld" | "dismissed",
  note: string | null,
  now: Date,
  t: Tunables = DEFAULT_TUNABLES,
): CloseReportResult {
  return db
    .transaction((): CloseReportResult => {
      const report = getReport(db, reportId);
      if (report === null) return { ok: false, error: "not_found" };
      if (report.status === "closed") return { ok: false, error: "already_closed" };
      const reporter = getMember(db, report.reporter_id);
      const reporterDeleted = reporter === null || reporter.status === "deleted";
      if (
        report.reporter_gender === "woman" &&
        report.subject_gender === "man" &&
        report.contacted_reporter_at === null &&
        !reporterDeleted
      ) {
        throw new OperatorRuleError("contact_required", "contact the person who made this report before closing it");
      }
      const at = now.toISOString();
      db.query("UPDATE report SET status = 'closed', outcome = ?, closed_at = ?, close_note = ? WHERE id = ?").run(
        outcome,
        at,
        note,
        reportId,
      );
      recordAction(db, { action: "report_close", subjectType: "report", subjectId: reportId, detail: { outcome }, now });
      let fileKeys: string[] = [];
      if (outcome === "upheld") {
        const erased = eraseMember(db, report.subject_id, { kind: "ban", pepper, reason: "report_upheld" }, now, t);
        if (erased.ok) fileKeys = erased.fileKeys;
      } else {
        const others = db.query("SELECT 1 FROM report WHERE subject_id = ? AND status = 'open'").get(report.subject_id);
        const member = getMember(db, report.subject_id);
        if (others === null && member !== null && member.status === "suspended" && member.status_reason === "report") {
          // A stop reached while they were suspended listed the number, so they come back stopped even if they were active before.
          const stopListed = member.phone_e164 !== null && banReason(db, pepper, member.phone_e164) === "downvote_stop";
          if (report.subject_status_before === "active" && !stopListed) {
            db.query("UPDATE member SET status = 'active', status_reason = NULL, updated_at = ? WHERE id = ?").run(at, member.id);
            restorePlans(db, member.id, suspensionStart(db, report), now, t);
          } else if (report.subject_status_before === "active" || report.subject_status_before === "stopped") {
            db.query("UPDATE member SET status = 'stopped', status_reason = 'downvote_stop', updated_at = ? WHERE id = ?").run(
              at,
              member.id,
            );
          }
        }
      }
      return { ok: true, fileKeys };
    })
    .immediate();
}

/**
 * When the suspension a dismissal ends began: the earliest report about the person that was still open at some moment of the chain
 * of open reports ending with this one. All of them are closed by now (a dismissal reinstates only when none is open).
 */
function suspensionStart(db: Database, report: ReportRow): string {
  let start = report.created_at;
  for (;;) {
    const earlier = (
      db
        .query(
          "SELECT MIN(created_at) AS at FROM report WHERE subject_id = ?1 AND created_at < ?2 AND (closed_at IS NULL OR closed_at >= ?2)",
        )
        .get(report.subject_id, start) as { at: string | null }
    ).at;
    if (earlier === null) return start;
    start = earlier;
  }
}

/**
 * Gives back, where it still can, the plans a dismissed suspension withdrew: each becomes a new plan for the same show and group type
 * when the show can still take one (before T-24h) and the person has no live plan for it. An approved ticket still on file moves to
 * the new plan, which then waits for a group as before. A group the person left is not rejoined: it has moved on without them.
 */
function restorePlans(db: Database, memberId: string, since: string, now: Date, t: Tunables): void {
  const withdrawn = db
    .query(
      "SELECT * FROM plan WHERE member_id = ? AND state = 'withdrawn' AND reason = 'suspended' AND updated_at >= ? ORDER BY created_at",
    )
    .all(memberId, since) as PlanRow[];
  for (const old of withdrawn) {
    const made = createPlan(db, { memberId, eventId: old.event_id, groupType: old.group_type, now }, t);
    if (!made.ok) continue;
    const ticket = latestTicket(db, old.id);
    if (ticket?.status !== "approved" || ticket.file_deleted_at !== null) continue;
    db.query("UPDATE ticket_proof SET plan_id = ? WHERE id = ?").run(made.plan.id, ticket.id);
    const checking = movePlan(db, made.plan, { type: "ticket_uploaded" }, now);
    if (checking !== null) movePlan(db, checking, { type: "ticket_approved" }, now);
  }
}

export type AccountActionResult = { ok: true } | { ok: false; error: "not_found" | "not_allowed" };

/** Suspends an active or stopped member: signed out, plans withdrawn, out of done groups. They get a 403 until reinstated. */
export function suspendMember(db: Database, memberId: string, now: Date, t: Tunables = DEFAULT_TUNABLES): AccountActionResult {
  return db
    .transaction((): AccountActionResult => {
      const member = getMember(db, memberId);
      if (member === null || member.status === "deleted") return { ok: false, error: "not_found" };
      if (member.status !== "active" && member.status !== "stopped") return { ok: false, error: "not_allowed" };
      db.query("UPDATE member SET status = 'suspended', status_reason = 'operator', updated_at = ? WHERE id = ?").run(
        now.toISOString(),
        memberId,
      );
      removeFromGroups(db, memberId, now, t);
      recordAction(db, { action: "member_suspend", subjectType: "member", subjectId: memberId, now });
      return { ok: true };
    })
    .immediate();
}

/**
 * Puts a suspended or stopped member back to active. A member with an open report is refused: the report has to be closed first.
 * A stopped member's `downvote_stop` row leaves the ban list, and the time is kept on the member (`stop_baseline_at`) as the point
 * the stop rule counts downvotes from; the action row alone would be purged after a year. A suspended member whose number is still listed as a stop (the operator suspended them while stopped) goes back
 * to `stopped`. Withdrawn plans stay withdrawn.
 */
export function reinstateMember(db: Database, pepper: string, memberId: string, now: Date): AccountActionResult {
  return db
    .transaction((): AccountActionResult => {
      const member = getMember(db, memberId);
      if (member === null || member.status === "deleted") return { ok: false, error: "not_found" };
      if (member.status !== "suspended" && member.status !== "stopped") return { ok: false, error: "not_allowed" };
      if (db.query("SELECT 1 FROM report WHERE subject_id = ? AND status = 'open'").get(memberId) !== null) {
        return { ok: false, error: "not_allowed" };
      }
      const phone = member.phone_e164;
      const stopListed = phone !== null && banReason(db, pepper, phone) === "downvote_stop";
      const at = now.toISOString();
      if (member.status === "suspended" && stopListed) {
        db.query(
          "UPDATE member SET status = 'stopped', status_reason = 'downvote_stop', stop_baseline_at = ?1, updated_at = ?1 WHERE id = ?2",
        ).run(at, memberId);
      } else {
        if (member.status === "stopped" && stopListed) removeBan(db, pepper, phone);
        db.query("UPDATE member SET status = 'active', status_reason = NULL, stop_baseline_at = ?1, updated_at = ?1 WHERE id = ?2").run(
          at,
          memberId,
        );
      }
      recordAction(db, { action: REINSTATE_ACTION, subjectType: "member", subjectId: memberId, now });
      return { ok: true };
    })
    .immediate();
}

export type BanMemberResult = { ok: true; fileKeys: string[] } | { ok: false; error: "not_found" };

/** Bans a member: the number goes on the ban list as `operator` and the account is erased. The caller deletes the returned files after the commit. */
export function banMember(db: Database, pepper: string, memberId: string, now: Date, t: Tunables = DEFAULT_TUNABLES): BanMemberResult {
  return db
    .transaction((): BanMemberResult => {
      const erased = eraseMember(db, memberId, { kind: "ban", pepper, reason: "operator" }, now, t);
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
export function eraseMemberOnRequest(db: Database, memberId: string, now: Date, t: Tunables = DEFAULT_TUNABLES): BanMemberResult {
  return db
    .transaction((): BanMemberResult => {
      const erased = eraseMember(db, memberId, { kind: "request" }, now, t);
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
