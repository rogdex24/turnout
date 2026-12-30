import { TAG_FACETS } from "../catalog/tagVocabulary.js";
import { istCalendarDate, nextSevenDaysIst, tonightBoundsIst, weekendRangeIst } from "../utils/time.js";
import type { ListingFilters } from "./types.js";

/**
 * The filters the listing and the map have in common, and the link from each to the other. Category, area and free travel
 * across; the rest (dates, price, source on the listing; the window, search, grouping and selection on the map) belong to
 * one side. The listing writes `free=true` and the map `free=1`; each side reads both.
 */
export interface SharedFilters {
  category: string | null;
  area: string | null;
  free: boolean;
}

const query = (pairs: Array<[string, string | null]>): string => {
  const params = new URLSearchParams();
  for (const [key, value] of pairs) if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
};

/** The listing for these filters. */
export const listHref = ({ category, area, free }: SharedFilters): string =>
  `/${query([
    ["category", category],
    ["area", area],
    ["free", free ? "true" : null],
  ])}`;

/** The map for these filters. */
export const mapHref = ({ category, area, free }: SharedFilters): string =>
  `/map${query([
    ["category", category],
    ["area", area],
    ["free", free ? "1" : null],
  ])}`;

/** The dates a quick choice of the listing stands for. */
export type QuickDates = "today" | "tonight" | "weekend" | "week";
type Dates = Pick<ListingFilters, "from" | "to" | "fromIso" | "toIso">;

export const NO_DATES: Dates = { from: null, to: null, fromIso: null, toIso: null };

export function quickDates(choice: QuickDates, now: Date): Dates {
  if (choice === "tonight") return { ...NO_DATES, ...tonightBoundsIst(now) };
  const day = istCalendarDate(now);
  const range = choice === "today" ? { from: day, to: day } : choice === "weekend" ? weekendRangeIst(now) : nextSevenDaysIst(now);
  return { ...NO_DATES, ...range };
}

/** The quick choice these dates are, or null when they are the reader's own or there are none. */
export function quickDatesOf(filters: Dates, now: Date): QuickDates | null {
  const same = (choice: QuickDates) => {
    const dates = quickDates(choice, now);
    return (["from", "to", "fromIso", "toIso"] as const).every((key) => dates[key] === filters[key]);
  };
  return (["today", "tonight", "weekend", "week"] as const).find(same) ?? null;
}

const QUICK_PATH: Partial<Record<QuickDates, string>> = { today: "/today", tonight: "/tonight", weekend: "/this-weekend" };

/** The listing for all of these filters. `at` is the page they belong to when it is not the city's: a venue's. */
export function listingHref(filters: ListingFilters, now: Date, at?: string): string {
  const choice = quickDatesOf(filters, now);
  const quick = at ? undefined : choice && QUICK_PATH[choice];
  const text = (value: number | null) => (value === null ? null : String(value));
  const params = query([
    ["category", filters.category],
    ["area", filters.area],
    ["source", filters.source],
    ...TAG_FACETS.map((facet): [string, string | null] => [facet, filters.tags[facet] ?? null]),
    ["from", quick ? null : filters.from],
    ["to", quick ? null : filters.to],
    ["max_price", text(filters.maxPrice)],
    ["free", filters.free ? "true" : null],
    ["organiser", filters.organiserId],
    ["newcomer_friendly", filters.newcomerFriendly ? "1" : null],
    ["lat", text(filters.lat)],
    ["lng", text(filters.lng)],
    ["radius_km", text(filters.radiusKm)],
    ["sort", filters.sortByTime ? "time" : null],
  ]);
  if (!at && !quick && params === "?free=true") return "/free";
  return `${at ?? quick ?? "/"}${params}`;
}
