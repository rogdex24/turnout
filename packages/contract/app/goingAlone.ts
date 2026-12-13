import { z } from "zod";

/**
 * "I'm going alone" on an event. A member marks it, and may let the host's team know their first name so someone can greet them.
 * The public sees only a count, and only from `GOING_ALONE_PUBLIC_MIN` up, so one person is never singled out.
 */

/** The public count is shown from this many members up. Below it the count reads 0. */
export const GOING_ALONE_PUBLIC_MIN = 2;

/** The count the public sees for `n` members going alone: `n`, or 0 below the minimum. */
export const publicGoingAloneCount = (n: number): number => (n >= GOING_ALONE_PUBLIC_MIN ? n : 0);

/**
 * PUT /events/:eventId/going-alone. `tellHost` lets the host's team see the member's first name for this event, from 24 hours
 * before it until it ends. Answers 204, the first time and on a repeat (a repeat replaces `tellHost`). 404 for an event that is
 * not listed, 409 `outside_window` once it has ended.
 */
export const goingAloneRequestSchema = z.object({ tellHost: z.boolean() }).strict();
export type GoingAloneRequest = z.infer<typeof goingAloneRequestSchema>;

/** GET and DELETE /events/:eventId/going-alone take no query, and DELETE an empty body (or `{}`). DELETE answers 204. */
export const goingAloneEmptySchema = z.object({}).strict();

/** GET /events/:eventId/going-alone: the caller's mark, or null when they have not said they are going alone. */
export const goingAloneResponseSchema = z.object({
  goingAlone: z.object({ mine: z.boolean(), tellHost: z.boolean() }).nullable(),
});
export type GoingAloneResponse = z.infer<typeof goingAloneResponseSchema>;
