import { TAGS } from "@turnout/contract/tags";
import { type EventFilters, istDate } from "./eventList";

/**
 * What Home is filtered by. The window is "this weekend" or everything upcoming; the area is one pill; Solo-friendly,
 * Beginner-friendly and Welcoming to newcomers are independent chips; the activity is one chip at a time.
 */
export interface HomeFilters {
  window: "weekend" | "upcoming";
  area: string | null;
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
  solo: false,
  beginner: false,
  welcoming: false,
  activity: null,
};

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

/** Anything narrower than the window: an area or a chip. */
export function isNarrowed(filters: HomeFilters): boolean {
  return filters.area !== null || filters.solo || filters.beginner || filters.welcoming || filters.activity !== null;
}

/** "Clear filters" drops the area and the chips and keeps the window. */
export function clearFilters(filters: HomeFilters): HomeFilters {
  return { ...DEFAULT_HOME_FILTERS, window: filters.window };
}

/** The `/api/events` query for these filters. Only set fields are sent, so the cache key stays small and stable. */
export function toEventFilters(filters: HomeFilters, now: number): EventFilters {
  return {
    ...(filters.window === "weekend" ? weekendRange(now) : {}),
    ...(filters.area === null ? {} : { area: filters.area }),
    ...(filters.solo ? { audience: "solo-friendly" } : {}),
    ...(filters.beginner ? { skill: "beginner" } : {}),
    ...(filters.welcoming ? { newcomer_friendly: "1" as const } : {}),
    ...(filters.activity === null ? {} : { activity: filters.activity }),
  };
}
