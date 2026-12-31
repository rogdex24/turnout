import type { Database } from "bun:sqlite";
import { NEWCOMER_MIN_REVIEWS, NEWCOMER_WELCOMED_PERCENT, type PublicReview, type ReviewRollup } from "@turnout/contract/app/reviews";

/**
 * The public read of member reviews, shared by the site and the app. It lives here because `web` may not import `social`, which
 * owns the `review` table; reading it is SQL only. Only `visible` reviews are ever read here, so a hidden or removed review never
 * reaches a page, a list or a rollup.
 */

export const REVIEW_PAGE = 20;

interface PublicReviewRow {
  id: string;
  first_name: string | null;
  rating: number;
  newcomer_friendly: PublicReview["newcomerFriendly"];
  was_welcomed: number;
  would_return: number;
  body: string | null;
  created_at: string;
  host_reply: string | null;
  host_replied_at: string | null;
}

/** An event's visible reviews, newest first, one page after the cursor (a review id). The reviewer is their first name only. */
export function visibleReviews(
  db: Database,
  eventId: string,
  after: string | undefined,
  limit = REVIEW_PAGE,
): { reviews: PublicReview[]; next: string | null } {
  const rows = db
    .query(
      `SELECT r.id, p.first_name, r.rating, r.newcomer_friendly, r.was_welcomed, r.would_return, r.body, r.created_at,
              r.host_reply, r.host_replied_at
       FROM review r LEFT JOIN member_private p ON p.member_id = r.member_id
       WHERE r.event_id = ?1 AND r.state = 'visible' AND (?2 IS NULL OR r.id < ?2)
       ORDER BY r.id DESC LIMIT ?3`,
    )
    .all(eventId, after ?? null, limit + 1) as PublicReviewRow[];
  const page = rows.slice(0, limit);
  return {
    reviews: page.map((row) => ({
      id: row.id,
      firstName: row.first_name,
      rating: row.rating,
      newcomerFriendly: row.newcomer_friendly,
      wasWelcomed: row.was_welcomed === 1,
      wouldReturn: row.would_return === 1,
      body: row.body,
      createdAt: row.created_at,
      hostReply: row.host_reply,
      hostRepliedAt: row.host_replied_at,
    })),
    next: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/** What a rollup is over: one event, every event of a host, or every date of a series. */
export type RollupScope = "event" | "organiser" | "series";

// Fixed column names only: the scope picks one, never a caller's string.
const SCOPE_COLUMN: Record<RollupScope, string> = { event: "e.id", organiser: "e.organiser_id", series: "e.series_id" };

/**
 * The visible reviews in a scope, one per member: their newest. "I went" is the member's own word, so one person who reviews every
 * evening of a host is still one voice.
 */
const newestPerMember = (
  scope: RollupScope,
  from = "review r JOIN event e ON e.id = r.event_id",
): string => `SELECT r.*, ${SCOPE_COLUMN[scope]} AS scope_id,
    ROW_NUMBER() OVER (PARTITION BY ${SCOPE_COLUMN[scope]}, r.member_id ORDER BY r.id DESC) AS nth
  FROM ${from}
  WHERE r.state = 'visible' AND ${SCOPE_COLUMN[scope]} IS NOT NULL`;

/** For one event, host or series: CROSS JOIN has SQLite start from its events. Left to choose, it reads every visible review. */
const ITS_EVENTS_FIRST = "event e CROSS JOIN review r ON r.event_id = e.id";

/**
 * Average rating, count and newcomer-friendly answers over the visible reviews in a scope, one per member. A host's and a series'
 * rollups are the same query over their events ("4.6 from 38 members who went").
 */
export function reviewRollup(db: Database, scope: RollupScope, id: string): ReviewRollup {
  const row = db
    .query(
      `SELECT COUNT(*) AS count, AVG(rating) AS average,
              COALESCE(SUM(newcomer_friendly = 'yes'), 0) AS yes,
              COALESCE(SUM(newcomer_friendly = 'somewhat'), 0) AS somewhat,
              COALESCE(SUM(newcomer_friendly = 'no'), 0) AS no,
              COALESCE(SUM(was_welcomed), 0) AS welcomed
       FROM (${newestPerMember(scope, ITS_EVENTS_FIRST)} AND ${SCOPE_COLUMN[scope]} = ?) WHERE nth = 1`,
    )
    .get(id) as { count: number; average: number | null; yes: number; somewhat: number; no: number; welcomed: number };
  return {
    count: row.count,
    averageRating: row.average === null ? null : Math.round(row.average * 10) / 10,
    newcomerFriendly: { yes: row.yes, somewhat: row.somewhat, no: row.no },
    welcomed: row.welcomed,
  };
}

/**
 * The ids of hosts whose visible reviews meet the newcomer bar, as a subquery for `organiser_id IN (...)`. The same rule as
 * `newcomerScore` in the contract, in integer arithmetic so the two agree at the boundary.
 */
export const WELCOMING_HOSTS_SQL = `SELECT scope_id FROM (${newestPerMember("organiser")}) WHERE nth = 1
  GROUP BY scope_id
  HAVING COUNT(*) >= ${NEWCOMER_MIN_REVIEWS} AND SUM(was_welcomed) * 100 >= COUNT(*) * ${NEWCOMER_WELCOMED_PERCENT}`;
