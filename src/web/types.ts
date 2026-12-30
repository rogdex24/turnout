import type { Category } from "../catalog/category.js";
import type { TagFacet } from "../catalog/tagVocabulary.js";

/** One event as the site reads it: the listing, detail, API and ICS shape. */
export interface EventCard {
  id: string;
  sourceEventId: string;
  publicId: string;
  title: string;
  timeKind: "timed" | "date-only";
  startsAt: string;
  endsAt: string | null;
  venueName: string | null;
  address: string | null;
  area: string;
  /** The venue's point when it is exact (resolved or set by hand), never a listing's own claim. "Near me" measures from it. */
  latitude: number | null;
  longitude: number | null;
  categories: string;
  category: Category;
  isFree: number;
  priceMin: number | null;
  /** JSON array of `TicketPrice`. */
  tickets: string;
  source: string;
  /** The site `sourceUrl` opens and the picture is from. `source` is the primary listing's. */
  linkSource: string;
  sourceUrl: string;
  /** The source's own picture, as it gave it. */
  imageUrl: string | null;
  description: string | null;
  seriesId: string | null;
  organiserId: string | null;
  organiserName: string | null;
  /** Comma-separated tag ids, in no order; `eventTagIds` orders them. */
  tagIds: string | null;
}

export type NowFn = () => Date;

/** Called with the canonical id of an event or host page the site is about to serve. */
export type OnView = (kind: "event" | "host", id: string) => void;

export interface ListingFilters {
  area: string | null;
  category: string | null;
  source: string | null;
  free: boolean;
  from: string | null;
  to: string | null;
  /** Precise ISO bounds (override from/to day strings when set). */
  fromIso: string | null;
  toIso: string | null;
  maxPrice: number | null;
  lat: number | null;
  lng: number | null;
  radiusKm: number | null;
  /** With a point, keep the radius but order by start time (`sort=time`) instead of by distance. */
  sortByTime?: boolean;
  venueId: string | null;
  /** Only these events: the ones a search found. */
  eventIds?: string[];
  /** At most one tag slug per facet (`?skill=beginner&language=telugu`); an event must carry every one. */
  tags: Partial<Record<TagFacet, string>>;
  organiserId: string | null;
  /** Only events whose host meets the newcomer bar (`newcomer_friendly=1`). */
  newcomerFriendly?: boolean;
}

/**
 * How many events each filter value would show, so the reader can see what is
 * worth clicking instead of picking a value that returns nothing.
 *
 * Counted over the listing's date window and eligibility only. The other active
 * filters are deliberately ignored, so a facet's numbers do not shift as the
 * reader narrows an unrelated one.
 */
export interface FacetCounts {
  category: Map<string, number>;
  source: Map<string, number>;
  area: Map<string, number>;
  /** Keyed by tag id (`skill:beginner`). */
  tags: Map<string, number>;
  total: number;
}

export interface ListingEntry {
  row: EventCard;
  /** Further dates of the same run, beyond the one this card shows. */
  moreDates: number;
}

export type EventCursor =
  | { kind: "time"; startsAt: string; id: string }
  | { kind: "distance"; startsAt: string; id: string; distance: number };

/**
 * What a newcomer reads before going: the host's details, with the event's own note and findUs winning over the host's. Built from public
 * columns only; organiser_contact is never read for it.
 */
export interface NewcomerDetails {
  organiserId: string | null;
  organiserName: string | null;
  organiserSlug: string | null;
  instagram: string | null;
  website: string | null;
  newcomerNote: string | null;
  skillLevel: string | null;
  whatToBring: string | null;
  typicalSize: string | null;
  food: string | null;
  alcohol: string | null;
  takingPart: string | null;
  /** The event's own line, else the host's while it is fresh (`findUsFreshSince`) and the event is at the place it is about. */
  findUs: string | null;
  /** JSON array of language names. */
  languages: string;
  /** The series' rule ("every Saturday, 4 pm") while the series is active. */
  repeats: string | null;
  /** The series while it is active. */
  seriesId: string | null;
}

export interface OrganiserPageRow
  extends Omit<NewcomerDetails, "repeats" | "seriesId" | "findUs" | "organiserId" | "organiserName" | "organiserSlug"> {
  id: string;
  name: string;
  slug: string;
}
