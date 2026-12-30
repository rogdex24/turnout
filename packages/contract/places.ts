import { z } from "zod";
import { eventSchema } from "./events.js";

/**
 * A place: somewhere to go alone on any day, such as a lake walk or a museum. It is no venue of an event (`catalog/venue.ts`), and it
 * has no hours, fee, rating or "open now", because we do not know them on the day.
 */
export const PLACE_KINDS = ["walk", "water", "heritage", "museum", "arts", "market", "quiet"] as const;
export type PlaceKind = (typeof PLACE_KINDS)[number];

/** The words both the app and the site show. */
export const PLACE_KIND_LABELS: Record<PlaceKind, string> = {
  walk: "Walk",
  water: "By the water",
  heritage: "Heritage",
  museum: "Museum",
  arts: "Arts",
  market: "Market",
  quiet: "Quiet spot",
};

/** Who said where the place is. OpenStreetMap's points need its credit on the page. */
export const PLACE_POINT_SOURCES = ["wikidata", "osm", "manual"] as const;
export type PlacePointSource = (typeof PLACE_POINT_SOURCES)[number];

export const PLACE_NAME_MAX = 80;
/** The line, "On your own" and "Before you go", each. */
export const PLACE_TEXT_MAX = 140;
/** Home's row in the app and the link in the site's footer show from this many published places. */
export const PLACES_MIN = 6;
/** The operator is told to check a place's facts again after this many days. */
export const PLACE_CHECK_DAYS = 180;
/** What is on near a place: this close, this far ahead, and at most this many. */
export const PLACE_NEARBY = { km: 1, days: 14, max: 5 } as const;

/** Said on every place, whatever we know about it. */
export const PLACE_HOURS_NOTE = "Hours and entry can change. Check before you go.";
export const PLACE_PHOTO_CHANGES = "Cropped and resized";
export const OSM_CREDIT = { text: "© OpenStreetMap contributors", url: "https://www.openstreetmap.org/copyright" } as const;

/** An address of the import file or the admin's form, as the table's CHECK wants it: `new URL` alone also takes "https:example.com". */
export const placeAddressSchema = z
  .string()
  .trim()
  .startsWith("https://", "an address starts with https://")
  .pipe(z.url("that is not an address"));

export const placePhotoSchema = z.object({
  /** A path on the server that answers. It never changes for one picture, so it can be kept for good. */
  url: z.string(),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
  author: z.string(),
  licence: z.string(),
  licence_url: z.string(),
  /** The photo's own page, where the author published it. */
  source_url: z.string(),
});
export type PlacePhoto = z.infer<typeof placePhotoSchema>;

export const placeSchema = z.object({
  slug: z.string(),
  /** The public page, for sharing. */
  url: z.string(),
  name: z.string(),
  kind: z.enum(PLACE_KINDS),
  area: z.string(),
  lat: z.number(),
  lng: z.number(),
  line: z.string(),
  photo: placePhotoSchema,
});
export type Place = z.infer<typeof placeSchema>;

/** GET /api/places: the published ones, in an order that mixes kinds and areas. */
export const placesSchema = z.object({ places: z.array(placeSchema) });

/** GET /api/places/:slug. */
export const placeDetailSchema = placeSchema.extend({
  /** What a person on their own can do there. */
  alone: z.string(),
  heads_up: z.string().nullable(),
  official_url: z.string().nullable(),
  point_source: z.enum(PLACE_POINT_SOURCES),
  /** The day the facts were last checked, YYYY-MM-DD. */
  checked_at: z.string(),
  /** Events to come near it, soonest first (`PLACE_NEARBY`). */
  nearby: z.array(eventSchema),
});
export type PlaceDetail = z.infer<typeof placeDetailSchema>;

/** Goes round the kinds, and within a kind round the areas, so the first screen is not four lakes in one suburb. The same input gives the same order. */
export function mixPlaces<T extends Pick<Place, "kind" | "area">>(places: readonly T[]): T[] {
  const rest = [...places];
  const used = new Map<string, number>();
  const count = (key: string) => used.get(key) ?? 0;
  const mixed: T[] = [];
  while (rest.length > 0) {
    let at = 0;
    for (const [index, { kind, area }] of rest.entries()) {
      const leader = rest[at] as T; // at is an index of rest
      const byKind = count(`kind ${kind}`) - count(`kind ${leader.kind}`);
      if (byKind < 0 || (byKind === 0 && count(`area ${area}`) < count(`area ${leader.area}`))) at = index;
    }
    const [next] = rest.splice(at, 1) as [T];
    for (const key of [`kind ${next.kind}`, `area ${next.area}`]) used.set(key, count(key) + 1);
    mixed.push(next);
  }
  return mixed;
}
