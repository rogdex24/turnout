import { TAGS } from "@turnout/contract/tags";
import type { Point } from "./distance";
import { type EventFilters, istDate } from "./eventList";

/** The person's own place, rounded. `exact` is false when the phone's reading is too rough to print a distance from. */
export interface NearPlace extends Point {
  exact: boolean;
}

/**
 * What Home is filtered by. The window is "this weekend" or everything upcoming; the area or Near me is one pill; Solo-friendly,
 * Beginner-friendly and Welcoming to newcomers are independent chips; the activity is one chip at a time.
 */
export interface HomeFilters {
  window: "weekend" | "upcoming";
  area: string | null;
  /** Near me: where the person is. Never set together with an area. */
  near: NearPlace | null;
  solo: boolean;
  beginner: boolean;
  /** Only events whose host meets the newcomer bar in members' reviews. */
  welcoming: boolean;
  activity: string | null;
}

/** Upcoming first: early in the week "this weekend" is often empty, and an empty first screen says nothing about the city. */
export const DEFAULT_HOME_FILTERS: HomeFilters = {
  window: "upcoming",
  area: null,
  near: null,
  solo: false,
  beginner: false,
  welcoming: false,
  activity: null,
};

/** How far "near me" reaches. */
export const NEAR_RADIUS_KM = 5;

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 3_600_000;
const FRIDAY = 5;

/**
 * This weekend in India as IST days, Friday to Sunday inclusive. From Friday to Sunday it starts today; earlier in the week it is the
 * coming Friday to Sunday.
 */
export function weekendRange(now: number): { from: string; to: string } {
  const weekday = new Date(now + IST_OFFSET_MS).getUTCDay();
  // Days from today to this weekend's Sunday: 0 on Sunday, 1 on Saturday, ... 6 on Monday.
  const toSunday = (7 - weekday) % 7;
  const fromOffset = weekday === 0 || weekday >= FRIDAY ? 0 : FRIDAY - weekday;
  return { from: istDate(now + fromOffset * DAY_MS), to: istDate(now + toSunday * DAY_MS) };
}

/** The activity chips, in the vocabulary's order. */
export const ACTIVITY_CHIPS: readonly { slug: string; label: string }[] = TAGS.filter((tag) => tag.facet === "activity").map(
  ({ slug, label }) => ({ slug, label }),
);

/** Tapping the chosen activity clears it; tapping another picks that one instead. */
export function toggleActivity(filters: HomeFilters, slug: string): HomeFilters {
  return { ...filters, activity: filters.activity === slug ? null : slug };
}

/** Anything narrower than the window: an area, Near me or a chip. */
export function isNarrowed({ area, near, solo, beginner, welcoming, activity }: HomeFilters): boolean {
  return area !== null || near !== null || solo || beginner || welcoming || activity !== null;
}

/** The names of the filters in use, for usage data. Never what one is set to: an area or a place says where the person is. */
export function filterNames({ window, area, near, solo, beginner, welcoming, activity }: HomeFilters): string[] {
  const on = {
    weekend: window === "weekend",
    area: area !== null,
    near: near !== null,
    solo,
    beginner,
    welcoming,
    activity: activity !== null,
  };
  return Object.entries(on).flatMap(([name, used]) => (used ? [name] : []));
}

/** "Clear filters" drops the area or Near me and the chips and keeps the window. */
export function clearFilters(filters: HomeFilters): HomeFilters {
  return { ...DEFAULT_HOME_FILTERS, window: filters.window };
}

/** The `/api/events` query for these filters. Only set fields are sent, so the cache key stays small and stable. */
export function toEventFilters(filters: HomeFilters, now: number): EventFilters {
  return {
    ...(filters.window === "weekend" ? weekendRange(now) : {}),
    ...(filters.area === null ? {} : { area: filters.area }),
    ...(filters.near === null ? {} : { lat: filters.near.lat, lng: filters.near.lng, radius_km: NEAR_RADIUS_KM, sort: "time" as const }),
    ...(filters.solo ? { audience: "solo-friendly" } : {}),
    ...(filters.beginner ? { skill: "beginner" } : {}),
    ...(filters.welcoming ? { newcomer_friendly: "1" as const } : {}),
    ...(filters.activity === null ? {} : { activity: filters.activity }),
  };
}
