import type { Database } from "bun:sqlite";
import type { PublicReview, ReviewRollup } from "@turnout/contract/app/reviews";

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

/**
 * Average rating, count and newcomer-friendly answers over the visible reviews of one event.
 * shortcut: event scope only; the organiser and series rollups are the same query over `event.organiser_id` / `series_id` once
 * those columns land (schema-target step 3).
 */
export function reviewRollup(db: Database, eventId: string): ReviewRollup {
  const row = db
    .query(
      `SELECT COUNT(*) AS count, AVG(rating) AS average,
              COALESCE(SUM(newcomer_friendly = 'yes'), 0) AS yes,
              COALESCE(SUM(newcomer_friendly = 'somewhat'), 0) AS somewhat,
              COALESCE(SUM(newcomer_friendly = 'no'), 0) AS no
       FROM review WHERE event_id = ? AND state = 'visible'`,
    )
    .get(eventId) as { count: number; average: number | null; yes: number; somewhat: number; no: number };
  return {
    count: row.count,
    averageRating: row.average === null ? null : Math.round(row.average * 10) / 10,
    newcomerFriendly: { yes: row.yes, somewhat: row.somewhat, no: row.no },
  };
}
