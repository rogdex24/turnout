import type { Database } from "bun:sqlite";

/** Read-only views for the admin: accounts, failed notices and reels. */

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
      `SELECT m.id AS memberId, p.first_name AS firstName, p.gender, m.status, m.status_reason AS statusReason, m.created_at AS memberSince
       FROM member m LEFT JOIN profile p ON p.member_id = m.id WHERE m.id = ?`,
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
  return (db.query("SELECT id FROM member WHERE phone_e164 = ?").get(e164) as { id: string } | null)?.id ?? null;
}

/** One account for the operator. Null when there is no such member. */
export function accountDetail(db: Database, memberId: string): AccountDetail | null {
  const history = personHistory(db, memberId);
  if (history === null) return null;
  const member = db.query("SELECT phone_e164 AS phone FROM member WHERE id = ?").get(memberId) as { phone: string | null };
  const profile = db.query("SELECT group_pref AS groupPref FROM profile WHERE member_id = ?").get(memberId) as { groupPref: string } | null;
  const count = (sql: string): number => (db.query(sql).get(memberId) as { n: number }).n;
  return {
    ...history,
    phone: member.phone,
    groupPref: profile?.groupPref ?? null,
    activeSessions: count("SELECT COUNT(*) AS n FROM auth_session WHERE member_id = ? AND revoked_at IS NULL"),
    devices: count("SELECT COUNT(*) AS n FROM device WHERE member_id = ? AND disabled_at IS NULL"),
    actions: db
      .query(
        "SELECT action, created_at AS createdAt FROM operator_action WHERE subject_type = 'member' AND subject_id = ? ORDER BY id DESC LIMIT 50",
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
              (SELECT COUNT(*) FROM push_delivery d WHERE d.notice_id = n.id AND d.status = 'failed') AS failedDeliveries,
              (SELECT group_concat(DISTINCT d.error_code) FROM push_delivery d WHERE d.notice_id = n.id AND d.status = 'failed' AND d.error_code IS NOT NULL) AS codes
       FROM notice n
       WHERE n.push_state IN ('stale', 'no_device', 'not_sent')
          OR EXISTS (SELECT 1 FROM push_delivery d WHERE d.notice_id = n.id AND d.status = 'failed')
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
  /** The show is in `listable_event`; a reel whose show is not never reaches the feed. */
  listed: boolean;
  createdAt: string;
  unpublishedAt: string | null;
  saves: number;
}

/** Every reel, newest first, with its show and how many members saved it. */
export function reelList(db: Database): AdminReel[] {
  return (
    db
      .query(
        `SELECT r.id, r.shortcode, r.event_id AS eventId, e.title, e.starts_at AS startsAt,
                EXISTS (SELECT 1 FROM listable_event l WHERE l.id = r.event_id) AS listed,
                r.created_at AS createdAt, r.unpublished_at AS unpublishedAt,
                (SELECT COUNT(*) FROM reel_save s WHERE s.reel_id = r.id) AS saves
         FROM reel r JOIN event e ON e.id = r.event_id
         ORDER BY r.id DESC`,
      )
      .all() as (Omit<AdminReel, "listed"> & { listed: number })[]
  ).map((row) => ({ ...row, listed: row.listed === 1 }));
}
