import { z } from "zod";
import { normalizeHandle } from "../profile.js";

/**
 * "I'm coming" to an event whose host has no booking page (`hostApp` in `../hostLink`). It is our list, not the host's: nothing is
 * booked and no spot is held. Saying it shares nothing by itself. Sharing the member's name, number and, if they type it, their
 * Instagram name with the host is a second, separate choice.
 */

/**
 * PUT /events/:eventId/rsvp. `share: false` is on the list with nothing for the host. `share: true` lets the host have the first name
 * and number, and the Instagram name when one is sent. Answers 204, the first time and on a repeat (a repeat replaces the choice).
 * 404 for an event that is not listed, 409 `outside_window` once it has started, 409 `has_booking_page` when it can be booked on a page.
 */
export const rsvpRequestSchema = z
  .object({
    share: z.boolean(),
    instagram: z
      .string()
      .max(300)
      .transform((value, ctx) => {
        const handle = normalizeHandle("instagram", value);
        if (handle === null) {
          ctx.issues.push({ code: "custom", input: value, message: "bad_handle" });
          return z.NEVER;
        }
        return handle;
      })
      .optional(),
  })
  .strict()
  .refine((body) => body.share || body.instagram === undefined, { path: ["instagram"], message: "only with share" });
export type RsvpRequest = z.input<typeof rsvpRequestSchema>;

/** GET and DELETE /events/:eventId/rsvp take no query, and DELETE an empty body (or `{}`). DELETE answers 204. */
export const rsvpEmptySchema = z.object({}).strict();

/** GET /events/:eventId/rsvp: the caller's own answer, or null when they have not said they are coming. */
export const rsvpResponseSchema = z.object({
  rsvp: z
    .object({
      shared: z.boolean(),
      instagram: z.string().nullable(),
      /** Our team has handed the details to the host, so taking it back here no longer reaches them. */
      passed: z.boolean(),
    })
    .nullable(),
});
export type RsvpResponse = z.infer<typeof rsvpResponseSchema>;
