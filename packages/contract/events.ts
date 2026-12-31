import { z } from "zod";
import { reviewRollupSchema } from "./app/reviews.js";
import { CATEGORIES } from "./category.js";
import { TAG_FACETS, type TagFacet } from "./tags.js";

/** How much a newcomer needs to know already, as the operator sets it on a host. */
export const SKILL_LEVELS = ["none_needed", "beginner", "mixed", "experienced"] as const;
export type SkillLevel = (typeof SKILL_LEVELS)[number];

/** How many people usually come. */
export const TYPICAL_SIZES = ["small", "medium", "large"] as const;
export type TypicalSize = (typeof TYPICAL_SIZES)[number];

/** What a host says about the evening. Null means that nobody has said, and then nothing is shown. The words are the app's and the site's. */
export const FOODS = ["veg_only", "veg_available", "none"] as const;
export type Food = (typeof FOODS)[number];
export const FOOD_LABELS: Record<Food, string> = {
  veg_only: "Vegetarian only",
  veg_available: "Vegetarian food available",
  none: "No food",
};

export const ALCOHOLS = ["none", "served"] as const;
export type Alcohol = (typeof ALCOHOLS)[number];
export const ALCOHOL_LABELS: Record<Alcohol, string> = { none: "No alcohol", served: "Alcohol is served" };

export const TAKING_PARTS = ["watch_ok", "everyone_joins"] as const;
export type TakingPart = (typeof TAKING_PARTS)[number];
export const TAKING_PART_LABELS: Record<TakingPart, string> = { watch_ok: "You can just watch", everyone_joins: "Everyone joins in" };

/** The longest "how to find us" line. */
export const FIND_US_MAX = 120;

/**
 * The public event JSON from GET /api/events and GET /api/events/:publicId (snake_case, as the
 * server writes it today). The app reads it through these schemas. Responses are not `.strict()`:
 * the server may add fields without breaking an older app.
 */
export const eventVenueSchema = z.object({
  name: z.string().nullable(),
  area: z.string(),
  /** The exact point, or null: the server never sends the middle of an area as if it were the venue. */
  lat: z.number().nullable(),
  lng: z.number().nullable(),
});

export const eventSchema = z.object({
  id: z.string(),
  url: z.string(),
  title: z.string(),
  is_all_day: z.boolean(),
  starts_at: z.string().nullable(),
  starts_at_local: z.string(),
  ends_at: z.string().nullable(),
  // One we add later is "other" to an app that does not know it. Refusing it would fail the whole list.
  category: z.enum(CATEGORIES).catch("other"),
  venue: eventVenueSchema,
  is_free: z.boolean(),
  /** The lowest price that lets one person in, whoever they are (`ticketPrices`). Null when unknown, or when every ticket is for a couple or a group. */
  price_min: z.number().nullable(),
  price_max: z.number().nullable(),
  currency: z.string(),
  /** The tickets the source lists, in its words and order (`TicketPrice`). Empty when it gives no names. Optional so an older server still parses. */
  tickets: z.array(z.object({ name: z.string(), price: z.number(), sold_out: z.boolean() })).optional(),
  source: z.object({ name: z.string(), url: z.string() }),
  ticket_url: z.string(),
  image_url: z.string().nullable(),
  /** Go-together is parked: the server sends `false`. Optional so the app stops depending on it. */
  group_eligible: z.boolean().optional(),
  /** Tag ids (`skill:beginner`), in vocabulary order. See `@turnout/contract/tags`. */
  tags: z.array(z.string()),
  /** The host, when the event has one. */
  organiser: z.object({ id: z.string(), name: z.string() }).nullable(),
});

/** What a member reads before going alone. The event's own note and `find_us` win over its host's; the rest is the host's. */
export const newcomerSchema = z.object({
  note: z.string().nullable(),
  // A value this app does not know, here and below, is one the host did not give.
  skill_level: z.enum(SKILL_LEVELS).nullable().catch(null),
  what_to_bring: z.string().nullable(),
  typical_size: z.enum(TYPICAL_SIZES).nullable().catch(null),
  languages: z.array(z.string()),
  // Optional, so an older server and a copy an older app saved still parse.
  food: z.enum(FOODS).nullable().catch(null).optional(),
  alcohol: z.enum(ALCOHOLS).nullable().catch(null).optional(),
  taking_part: z.enum(TAKING_PARTS).nullable().catch(null).optional(),
  /** How to find the host at the door, in one line. On an event only, never on a host's page. The event's own line wins. */
  find_us: z.string().nullable().optional(),
});

/** A recurring event. `repeats` is the operator's rule text ("every Saturday, 4 pm"), null when none is written. */
export const seriesSchema = z.object({ id: z.string(), repeats: z.string().nullable() });

export const eventDetailSchema = eventSchema.extend({
  description: z.string().nullable(),
  alternate_ticket_urls: z.array(z.string()),
  organiser: z
    .object({ id: z.string(), slug: z.string(), name: z.string(), instagram: z.string().nullable(), website: z.string().nullable() })
    .nullable(),
  /** The active series this date belongs to. */
  series: seriesSchema.nullable(),
  newcomer: newcomerSchema,
  /** Members going alone through Turnout, 0 below the public minimum (`app/goingAlone.ts`). Optional so an older server still parses. */
  going_alone_count: z.number().int().nonnegative().optional(),
  /**
   * `called_off` on an event that is not happening. Only a caller that asks with `?called_off=1` gets one, so an app that does not read
   * this field gets a 404 and never shows it as on. Absent on every other event.
   */
  status: z.literal("called_off").optional(),
  /** When a source last printed the event. Null for one added by hand. Optional so an older server still parses. */
  checked_at: z.string().nullable().optional(),
});

export const eventListResponseSchema = z.object({
  generated_at: z.string(),
  timezone: z.string(),
  city: z.string(),
  count: z.number().int().nonnegative(),
  next_cursor: z.string().nullable(),
  events: z.array(eventSchema),
  /** Only on a search (`q`): `closest` means nothing matched and these are near misses, so they are not results. */
  match: z.enum(["exact", "closest"]).optional(),
  /** Only on a search: how many events matched, or for `closest` how many are in this answer. `count` is always the latter. */
  total: z.number().int().nonnegative().optional(),
});

const dateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const tagSlugSchema = z
  .string()
  .min(1)
  .max(40)
  .regex(/^[a-z0-9-]+$/);

/**
 * Query for GET /api/events as the app sends it. `from` and `to` are IST calendar days, inclusive. Each tag facet takes one slug
 * (`skill=beginner`); an event must carry every one sent. `organiser` is a host id. `q` searches every upcoming event, best match
 * first, on one page. `lat`, `lng` and `radius_km` go together; without `sort=time` they order by distance.
 */
export const eventListQuerySchema = z
  .object({
    area: z.string().min(1).max(64),
    category: z.enum(CATEGORIES),
    from: dateSchema,
    to: dateSchema,
    ...(Object.fromEntries(TAG_FACETS.map((facet) => [facet, tagSlugSchema])) as Record<TagFacet, typeof tagSlugSchema>),
    organiser: z.string().min(1).max(64),
    /** Only events whose host meets the newcomer bar (`newcomerScore` in `./app/reviews`). */
    newcomer_friendly: z.literal("1"),
    q: z.string().trim().min(1).max(100),
    lat: z.coerce.number().min(-90).max(90),
    lng: z.coerce.number().min(-180).max(180),
    radius_km: z.coerce.number().positive().max(200),
    sort: z.literal("time"),
    cursor: z
      .string()
      .max(1024)
      .regex(/^[A-Za-z0-9_-]+$/),
    limit: z.coerce.number().int().min(1).max(1000),
  })
  .partial()
  .strict();

export type EventVenue = z.infer<typeof eventVenueSchema>;
export type ApiEvent = z.infer<typeof eventSchema>;
export type ApiEventDetail = z.infer<typeof eventDetailSchema>;
export type EventListResponse = z.infer<typeof eventListResponseSchema>;
export type EventListQuery = z.infer<typeof eventListQuerySchema>;
export type EventNewcomer = z.infer<typeof newcomerSchema>;
export type EventSeries = z.infer<typeof seriesSchema>;

/** GET /api/organisers/:id: a host's public page. Only a host with at least one listed event has one. */
export const organiserDetailSchema = z.object({
  id: z.string(),
  slug: z.string(),
  name: z.string(),
  /** The host's page on the public site. */
  url: z.string(),
  instagram: z.string().nullable(),
  website: z.string().nullable(),
  newcomer: newcomerSchema,
  /** The host's active series. */
  series: z.array(seriesSchema),
  /** Over the visible reviews of every event of this host. */
  rating: reviewRollupSchema,
});
export type OrganiserDetail = z.infer<typeof organiserDetailSchema>;
