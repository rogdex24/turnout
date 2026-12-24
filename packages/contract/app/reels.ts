import { z } from "zod";

/** An Instagram post or reel shortcode, the part of the link after /reel/ or /p/. */
export const instagramShortcodeSchema = z.string().regex(/^[A-Za-z0-9_-]{5,40}$/);

/** The shortcode from an Instagram reel or post link (www, a profile prefix and a query are fine), or null for anything else. */
export function instagramShortcode(link: string): string | null {
  const match = /^https:\/\/(?:www\.)?instagram\.com\/(?:[A-Za-z0-9._]+\/)?(?:reel|reels|p)\/([A-Za-z0-9_-]{5,40})\/?(?:[?#].*)?$/.exec(
    link.trim(),
  );
  return match?.[1] ?? null;
}

/** One reel in the feed: a video already on Instagram, and the event it is about. */
export const reelSchema = z.object({
  id: z.string(),
  source: z.literal("instagram"),
  shortcode: instagramShortcodeSchema,
  /** The event's public id: the app opens its detail from the catalogue. */
  eventId: z.string(),
  eventTitle: z.string(),
  /** The event's start, as an ISO time. For an all-day event it is IST midnight of the day and is not a start time. */
  startsAt: z.string(),
  /** The event has a date but no advertised time (the catalogue's `is_all_day`). Optional so an older server still parses. */
  isAllDay: z.boolean().optional(),
  /** The event's host, when it has one. Optional so an older server still parses. */
  hostId: z.string().nullable().optional(),
  /** The caller saved it. */
  saved: z.boolean(),
});
export type Reel = z.infer<typeof reelSchema>;

/** GET /reels?after=<cursor>. Newest first; `next` is the cursor for the following page, null at the end. */
export const reelFeedQuerySchema = z.object({ after: z.string().min(1).max(40).optional() }).strict();
export type ReelFeedQuery = z.infer<typeof reelFeedQuerySchema>;

export const reelFeedResponseSchema = z.object({ reels: z.array(reelSchema), next: z.string().nullable() });
export type ReelFeedResponse = z.infer<typeof reelFeedResponseSchema>;

/**
 * PUT and DELETE /reels/:reelId/save take no query and an empty body (or `{}`), and answer 204 with no body, the first time and
 * on a repeat. A save needs a reel the feed shows; an unsave works on any reel.
 */
export const reelSaveRequestSchema = z.object({}).strict();
