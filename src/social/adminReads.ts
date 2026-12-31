import type { Database } from "bun:sqlite";
import { hostApp } from "@turnout/contract/hostLink";
import { toComeBinds, toComeSql } from "../catalog/listability.js";
import { hostNamesVisible } from "./model/goingAlone.js";
import type { EventTimes } from "./model/review.js";
import { DEFAULT_TUNABLES, type Tunables } from "./model/tunables.js";
import { AGREED_SQL, PASSED_SQL } from "./rsvp.js";

/** Read-only views for the admin: accounts, failed notices, reels, members coming alone and "I'm coming" lists. */

export interface PersonHistory {
  memberId: string;
  /** Null once the account is erased. */
  firstName: string | null;
  gender: string | null;
  status: string;
  statusReason: string | null;
  memberSince: string;
}

/** One person's record. Null when there is no such member. */
export function personHistory(db: Database, memberId: string): PersonHistory | null {
  return db
    .query(
      `SELECT m.id AS memberId, p.first_name AS firstName, p.gender, m.state AS status, m.state_reason AS statusReason, m.created_at AS memberSince
       FROM member m LEFT JOIN member_private p ON p.member_id = m.id WHERE m.id = ?`,
    )
    .get(memberId) as PersonHistory | null;
}

export interface AccountDetail extends PersonHistory {
  phone: string | null;
  groupPref: string | null;
  activeSessions: number;
  devices: number;
  /** What the operator has done to this account: codes and times only. */
  actions: { action: string; createdAt: string }[];
}

/** The member id for a number, or null. Only a live account holds a number: an erased one has none. */
export function memberIdByPhone(db: Database, e164: string): string | null {
  return (db.query("SELECT member_id FROM member_private WHERE phone = ?").get(e164) as { member_id: string } | null)?.member_id ?? null;
}

/** One account for the operator. Null when there is no such member. */
export function accountDetail(db: Database, memberId: string): AccountDetail | null {
  const history = personHistory(db, memberId);
  if (history === null) return null;
  const profile = db.query("SELECT phone, group_kind_pref AS groupPref FROM member_private WHERE member_id = ?").get(memberId) as {
    phone: string;
    groupPref: string;
  } | null;
  const count = (sql: string): number => (db.query(sql).get(memberId) as { n: number }).n;
  return {
    ...history,
    phone: profile?.phone ?? null,
    groupPref: profile?.groupPref ?? null,
    activeSessions: count("SELECT COUNT(*) AS n FROM auth_session WHERE member_id = ? AND revoked_at IS NULL"),
    devices: count("SELECT COUNT(*) AS n FROM device WHERE member_id = ? AND disabled_at IS NULL"),
    actions: db
      .query(
        "SELECT action, created_at AS createdAt FROM operator_action WHERE subject_kind = 'member' AND subject_id = ? ORDER BY id DESC LIMIT 50",
      )
      .all(memberId) as AccountDetail["actions"],
  };
}

export interface FailedNotice {
  noticeId: string;
  kind: string;
  memberId: string;
  createdAt: string;
  pushState: string;
  /** Deliveries the push service refused, and the codes it gave. */
  failedDeliveries: number;
  errorCodes: string[];
}

/**
 * Notices that did not reach a phone: closed as stale, with no device, or with only devices on a platform that is not sending, or
 * with a delivery the push service refused. Newest first. The notice text is not here, only its kind.
 */
export function failedNotices(db: Database, limit = 200): FailedNotice[] {
  const rows = db
    .query(
      `SELECT n.id AS noticeId, n.kind, n.member_id AS memberId, n.created_at AS createdAt, n.push_state AS pushState,
              (SELECT COUNT(*) FROM push_delivery d WHERE d.notice_id = n.id AND d.state = 'failed') AS failedDeliveries,
              (SELECT group_concat(DISTINCT d.error_code) FROM push_delivery d WHERE d.notice_id = n.id AND d.state = 'failed' AND d.error_code IS NOT NULL) AS codes
       FROM notice n
       WHERE n.push_state IN ('stale', 'no_device', 'not_sent')
          OR EXISTS (SELECT 1 FROM push_delivery d WHERE d.notice_id = n.id AND d.state = 'failed')
       ORDER BY n.id DESC LIMIT ?`,
    )
    .all(limit) as (Omit<FailedNotice, "errorCodes"> & { codes: string | null })[];
  return rows.map(({ codes, ...n }) => ({ ...n, errorCodes: codes === null ? [] : codes.split(",").sort() }));
}

export interface AdminReel {
  id: string;
  shortcode: string;
  eventId: string;
  title: string;
  startsAt: string;
  /** The show is listed and still to come; a reel of any other show is not on the feed. */
  onFeed: boolean;
  createdAt: string;
  unpublishedAt: string | null;
  saves: number;
}

/** Every reel, newest first, with its show (the one it was merged into, if it was) and how many members saved it. */
export function reelList(db: Database, now: Date): AdminReel[] {
  return (
    db
      .query(
        `SELECT r.id, r.shortcode, e.id AS eventId, e.title, e.starts_at AS startsAt,
                (EXISTS (SELECT 1 FROM listable_event l WHERE l.id = e.id) AND ${toComeSql("e.")}) AS onFeed,
                r.created_at AS createdAt, r.unpublished_at AS unpublishedAt,
                (SELECT COUNT(*) FROM reel_save s WHERE s.reel_id = r.id) AS saves
         FROM reel r JOIN event own ON own.id = r.event_id JOIN event e ON e.id = COALESCE(own.merged_into, own.id)
         ORDER BY r.id DESC`,
      )
      .all(...toComeBinds(now)) as (Omit<AdminReel, "onFeed"> & { onFeed: number })[]
  ).map((row) => ({ ...row, onFeed: row.onFeed === 1 }));
}

export interface ComingAloneEvent {
  eventId: string;
  title: string;
  startsAt: string;
  /** Active members who asked for the host to know, by first name, oldest mark first. */
  firstNames: string[];
}

/**
 * For the admin's Coming alone page: each listed event inside its host window (`hostNamesVisible`) with the first names of active
 * members who set tell_host, soonest first. The operator passes them to the host. Nothing outside the window is returned.
 */
export function comingAloneForHosts(
  db: Database,
  now: Date,
  t: Pick<Tunables, "review" | "hostNamesLeadHours"> = DEFAULT_TUNABLES,
): ComingAloneEvent[] {
  const rows = db
    .query(
      `SELECT e.id AS eventId, e.title, e.starts_at AS startsAt, e.ends_at AS endsAt, e.time_kind AS timeKind, p.first_name AS firstName
       FROM going_alone g
       JOIN listable_event e ON e.id = g.event_id
       JOIN member m ON m.id = g.member_id AND m.state = 'active'
       JOIN member_private p ON p.member_id = g.member_id
       WHERE g.tell_host = 1 AND p.first_name IS NOT NULL
       ORDER BY e.starts_at, e.id, g.created_at`,
    )
    .all() as (EventTimes & { eventId: string; title: string; firstName: string })[];
  const out: ComingAloneEvent[] = [];
  for (const row of rows) {
    if (!hostNamesVisible(row, now, t)) continue;
    const last = out.at(-1);
    if (last?.eventId === row.eventId) last.firstNames.push(row.firstName);
    else out.push({ eventId: row.eventId, title: row.title, startsAt: row.startsAt, firstNames: [row.firstName] });
  }
  return out;
}

export interface RsvpEvent {
  eventId: string;
  title: string;
  startsAt: string;
  host: string | null;
  /** The WhatsApp or Instagram link people reach the host on. */
  link: string | null;
  /** Active members who said they are coming, and how many of them agreed the host may have their details. */
  coming: number;
  shared: number;
  /** Agreed since the operator last took the list for the host. */
  unpassed: number;
  /** The details may still go to the host: the event is listed, has no booking page and has not started. */
  open: boolean;
}

/** Every event someone said "I'm coming" to, latest start first. Counts only: names and numbers come from `passRsvpsToHost`. */
export function rsvpEvents(db: Database, now: Date, limit = 200): RsvpEvent[] {
  const rows = db
    .query(
      `SELECT e.id AS eventId, e.title, e.starts_at AS startsAt, e.booking_url AS link,
              o.name AS host, COUNT(*) AS coming, SUM(${AGREED_SQL}) AS shared,
              SUM(${AGREED_SQL} AND NOT ${PASSED_SQL}) AS unpassed,
              e.id IN (SELECT id FROM listable_event) AS listed
       FROM rsvp r
       JOIN member m ON m.id = r.member_id AND m.state = 'active'
       JOIN event e ON e.id = r.event_id
       LEFT JOIN organiser o ON o.id = e.organiser_id
       WHERE r.left_at IS NULL
       GROUP BY e.id ORDER BY e.starts_at DESC, e.id LIMIT ?`,
    )
    .all(limit) as (Omit<RsvpEvent, "open"> & { listed: number })[];
  return rows.map(({ listed, ...row }) => ({
    ...row,
    open: listed === 1 && hostApp(row.link) !== null && row.startsAt > now.toISOString(),
  }));
}
