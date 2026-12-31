import { z } from "zod";
import { CATEGORIES } from "../category.js";

/**
 * A member's own activity: the events they saved, the organisers and series they follow, the booking links they opened and whether
 * they say they booked. Saves drive the event reminder, follows drive the new-date notice, and clicks and answers are the
 * attribution count.
 */

/**
 * PUT and DELETE /events/:eventId/save, PUT and DELETE /organisers/:organiserId/follow and /series/:seriesId/follow take no
 * query and an empty body (or `{}`), and answer 204 with no body, the first time and on a repeat. A save needs an event the
 * catalogue lists and a follow needs a target with at least one such event; taking either back only needs the id.
 */
export const activityToggleRequestSchema = z.object({}).strict();

/** GET /saves and GET /follows take no query. */
export const activityListQuerySchema = z.object({}).strict();

/** One saved event, soonest first. The app opens its detail from the catalogue. */
export const savedEventSchema = z.object({
  eventId: z.string(),
  title: z.string(),
  /** The event's start, as an ISO time. For an all-day event it is IST midnight of the day and is not a start time. */
  startsAt: z.string(),
  isAllDay: z.boolean(),
  savedAt: z.string(),
  /** Optional so an older server still parses. */
  area: z.string().optional(),
  /** One this app does not know is "other", as in `eventSchema`. */
  category: z.enum(CATEGORIES).catch("other").optional(),
  venueName: z.string().nullable().optional(),
});
export type SavedEvent = z.infer<typeof savedEventSchema>;

/**
 * A saved event that is not in the catalogue any more, until its day ends. `called_off`: the operator called it off. `delisted`: no
 * site lists it now, and nobody told us why.
 */
export const goneSaveSchema = savedEventSchema.extend({ status: z.enum(["called_off", "delisted"]) });
export type GoneSave = z.infer<typeof goneSaveSchema>;

/** A start as people were told it. For an all-day event it is IST midnight of the day. */
export const eventTimeSchema = z.object({ startsAt: z.string(), isAllDay: z.boolean() });
export type EventTime = z.infer<typeof eventTimeSchema>;

/**
 * What moved for an event the caller plans to go to, since they first heard of it: from the notices we sent them, against what the
 * event says now. `backOn`: it was called off and is on again.
 */
export const eventChangeSchema = z.object({
  eventId: z.string(),
  time: z.object({ was: eventTimeSchema, now: eventTimeSchema }).nullable(),
  place: z.object({ was: z.string(), now: z.string() }).nullable(),
  backOn: z.boolean(),
});
export type EventChange = z.infer<typeof eventChangeSchema>;

/**
 * GET /saves: the caller's saved events that are still listed and still to come. `gone` holds those that are not listed any more, on
 * their own so an older app never shows one as if it were on. `changes` is every listed event of theirs that moved and has not started,
 * saved or not. Both are optional so an older server still parses.
 */
export const savedEventsResponseSchema = z.object({
  saves: z.array(savedEventSchema),
  gone: z.array(goneSaveSchema).optional(),
  changes: z.array(eventChangeSchema).optional(),
});
export type SavedEventsResponse = z.infer<typeof savedEventsResponseSchema>;

export const FOLLOW_KINDS = ["organiser", "series"] as const;
export const followKindSchema = z.enum(FOLLOW_KINDS);
export type FollowKind = z.infer<typeof followKindSchema>;

/** `name` is the organiser's name or the series' title. */
export const followSchema = z.object({ kind: followKindSchema, id: z.string(), name: z.string(), followedAt: z.string() });
export type Follow = z.infer<typeof followSchema>;

/** GET /follows: everything the caller follows, newest first. */
export const followsResponseSchema = z.object({ follows: z.array(followSchema) });
export type FollowsResponse = z.infer<typeof followsResponseSchema>;

/** Where a booking link was opened from. The public site's `/go/:eventId` records `web`; the app records `app`. */
export const CLICK_CHANNELS = ["web", "app"] as const;
export type ClickChannel = (typeof CLICK_CHANNELS)[number];

/** A short campaign or partner code carried on a link, for attribution. Letters, digits, `_` and `-` only. */
export const refCodeSchema = z.string().regex(/^[A-Za-z0-9_-]{1,40}$/);

/**
 * POST /events/:eventId/click: the app opened the event's booking link. Answers 204. The app opens the link itself; the server
 * only counts it.
 */
export const clickRequestSchema = z.object({ refCode: refCodeSchema.optional() }).strict();
export type ClickRequest = z.infer<typeof clickRequestSchema>;

/**
 * What the app does about a booking. The ticket site never tells us how a visit ended, so we ask. `ask` is a member who opened the
 * booking link and has not answered since, `booked` one who said they booked, `none` everyone else, including after a "not yet".
 */
export const BOOKING_STATES = ["none", "ask", "booked"] as const;
export type BookingState = (typeof BOOKING_STATES)[number];

/** GET /events/:eventId/booking takes no query. The caller's own state for a listed event. */
export const bookingResponseSchema = z.object({ state: z.enum(BOOKING_STATES) });
export type BookingResponse = z.infer<typeof bookingResponseSchema>;

/**
 * PUT /events/:eventId/booking: the member's answer to "Did you book?". A later answer replaces it. Answers 204. It is the member's
 * word, never proof of a payment.
 */
export const bookingAnswerRequestSchema = z.object({ booked: z.boolean() }).strict();
export type BookingAnswerRequest = z.infer<typeof bookingAnswerRequestSchema>;
