import { z } from "zod";

/**
 * Attendance and reviews. Only a member who said they went can review, and only after the event ended, inside the review window.
 * A review is a member's words: the app and the site label it so, and the operator never writes one.
 */

export const NEWCOMER_FRIENDLY = ["yes", "somewhat", "no"] as const;
export const newcomerFriendlySchema = z.enum(NEWCOMER_FRIENDLY);
export type NewcomerFriendly = z.infer<typeof newcomerFriendlySchema>;

export const REVIEW_STATES = ["visible", "hidden", "removed"] as const;
export type ReviewState = (typeof REVIEW_STATES)[number];

/** The longest review text and the longest host reply, in characters. */
export const REVIEW_BODY_MAX = 500;

/** PUT /events/:eventId/attendance ("I went") takes an empty body and answers 204, the first time and on a repeat. GET /me/passport and the DELETE take nothing either. */
export const attendRequestSchema = z.object({}).strict();

/**
 * GET /me/passport: every event the caller said they went to, newest start first. `openId` is the event page to open, null when there is
 * none any more. `eventId` is what DELETE /events/:eventId/attendance takes (an empty body; 204, also when there is nothing to remove,
 * and 403 `forbidden` while the caller's review of it is hidden or removed).
 */
export const passportStampSchema = z.object({
  eventId: z.string(),
  openId: z.string().nullable(),
  title: z.string(),
  hostName: z.string().nullable(),
  category: z.string(),
  area: z.string(),
  startsAt: z.string(),
  timeKind: z.enum(["timed", "date-only"]),
});
export type PassportStamp = z.infer<typeof passportStampSchema>;
export const passportResponseSchema = z.object({ stamps: z.array(passportStampSchema) });
export type PassportResponse = z.infer<typeof passportResponseSchema>;

/** PUT /events/:eventId/review writes or replaces the caller's review. An empty or blank body is stored as no text. */
export const reviewWriteRequestSchema = z
  .object({
    rating: z.number().int().min(1).max(5),
    newcomerFriendly: newcomerFriendlySchema,
    wasWelcomed: z.boolean(),
    wouldReturn: z.boolean(),
    body: z
      .string()
      .trim()
      .max(REVIEW_BODY_MAX)
      .nullable()
      .optional()
      .transform((value) => (value ? value : null)),
  })
  .strict();
export type ReviewWriteRequest = z.input<typeof reviewWriteRequestSchema>;

const reviewFields = {
  id: z.string(),
  rating: z.number().int().min(1).max(5),
  newcomerFriendly: newcomerFriendlySchema,
  wasWelcomed: z.boolean(),
  wouldReturn: z.boolean(),
  body: z.string().nullable(),
  createdAt: z.string(),
  hostReply: z.string().nullable(),
  hostRepliedAt: z.string().nullable(),
};

/** A visible review as anyone sees it. The reviewer is their first name only: never a phone, a photo or a handle. */
export const publicReviewSchema = z.object({ ...reviewFields, firstName: z.string().nullable() });
export type PublicReview = z.infer<typeof publicReviewSchema>;

/** The caller's own review, with its moderation state. */
export const myReviewSchema = z.object({ ...reviewFields, state: z.enum(REVIEW_STATES), updatedAt: z.string() });
export type MyReview = z.infer<typeof myReviewSchema>;

/** Visible reviews only, and for a host or a series only the newest of each member. `averageRating` is null when there are none. */
export const reviewRollupSchema = z.object({
  count: z.number().int(),
  averageRating: z.number().nullable(),
  newcomerFriendly: z.object({ yes: z.number().int(), somewhat: z.number().int(), no: z.number().int() }),
  /** How many said someone welcomed them. Optional so an older server still parses. */
  welcomed: z.number().int().optional(),
});
export type ReviewRollup = z.infer<typeof reviewRollupSchema>;

/**
 * The newcomer score needs visible reviews by this many members before it shows. Below three, one member's evening decides the whole claim;
 * three is the smallest count where a single outlier cannot carry it on its own.
 */
export const NEWCOMER_MIN_REVIEWS = 3;
/** The share of reviewers, in percent, who must have felt welcome for "Welcoming to newcomers". */
export const NEWCOMER_WELCOMED_PERCENT = 70;

/**
 * "9 of 10 felt welcome": the rollup's welcomed count when it meets the bar (enough reviews, and enough of them felt welcome),
 * otherwise null. The badge and the Home filter both use this bar; `src/catalog/reviews.ts` writes the same rule in SQL. It is what
 * members said, never our endorsement.
 */
export function newcomerScore(rollup: ReviewRollup): { welcomed: number; count: number } | null {
  const { count, welcomed } = rollup;
  if (welcomed === undefined || count < NEWCOMER_MIN_REVIEWS) return null;
  return welcomed * 100 >= count * NEWCOMER_WELCOMED_PERCENT ? { welcomed, count } : null;
}

/**
 * GET /events/:eventId/reviews?after=<cursor>. Readable without signing in, as the website shows the same reviews. Newest first;
 * `next` is the cursor for the following page, null at the end.
 */
export const eventReviewsQuerySchema = z.object({ after: z.string().min(1).max(40).optional() }).strict();

/**
 * Where an event is in the review rules, so the app never copies them: `not_started` (too early to say you went), `not_ended`
 * (you can say you went, not review yet), `open` (reviews can be written or edited), `closed` (the window has passed).
 */
export const REVIEW_WINDOWS = ["not_started", "not_ended", "open", "closed"] as const;
export const reviewWindowSchema = z.enum(REVIEW_WINDOWS);
export type ReviewWindow = z.infer<typeof reviewWindowSchema>;

export const eventReviewsResponseSchema = z.object({
  rollup: reviewRollupSchema,
  reviews: z.array(publicReviewSchema),
  next: z.string().nullable(),
  /** Optional so an older server still parses. */
  reviewWindow: reviewWindowSchema.optional(),
  /** The caller said they went. Only when signed in. */
  attended: z.boolean().optional(),
  /** The caller's own review, null when they have none. Only when signed in. */
  mine: myReviewSchema.nullable().optional(),
});
export type EventReviewsResponse = z.infer<typeof eventReviewsResponseSchema>;

export const reviewWriteResponseSchema = z.object({ review: myReviewSchema });
export type ReviewWriteResponse = z.infer<typeof reviewWriteResponseSchema>;
