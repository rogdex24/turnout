import type { PassportStamp } from "@turnout/contract/app/reviews";
import { iconCategory } from "@turnout/contract/category";
import { istDate } from "./eventList";
import { formatEventDay } from "./eventTime";

/** The day of an evening in India, `YYYY-MM-DD`. */
export const stampDay = (stamp: Pick<PassportStamp, "startsAt">): string => istDate(Date.parse(stamp.startsAt));

/** "Sat 17 Oct 2026". With the year, because a passport is kept for years. */
export function stampDate(stamp: Pick<PassportStamp, "startsAt">): string {
  const day = stampDay(stamp);
  return `${formatEventDay(day)} ${day.slice(0, 4)}`;
}

export interface PassportCounts {
  evenings: number;
  kinds: number;
  areas: number;
}

/** How many evenings, and how many kinds and parts of the city they were. "other" is neither a kind nor a part. */
export function passportCounts(stamps: readonly PassportStamp[]): PassportCounts {
  const different = (values: string[]) => new Set(values.filter((value) => value !== "other")).size;
  return {
    evenings: stamps.length,
    kinds: different(stamps.map((stamp) => iconCategory(stamp.category))),
    areas: different(stamps.map((stamp) => stamp.area)),
  };
}

/** In rows of `across`, in the order given. */
export function stampRows(stamps: readonly PassportStamp[], across: number): PassportStamp[][] {
  return Array.from({ length: Math.ceil(stamps.length / across) }, (_, i) => stamps.slice(i * across, (i + 1) * across));
}
