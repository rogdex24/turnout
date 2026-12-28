import { DAY_MS, istCalendarDate } from "../../utils/time.js";
import type { Tunables } from "./tunables.js";

/** A start as an event has it. A date-only event is stored at IST midnight of its day. */
export interface Start {
  startsAt: string;
  timeKind: "timed" | "date-only";
}

/**
 * Whether two starts are the same to someone who plans to go: less than `smallMoveMinutes` apart, or on the same day when one of the
 * two has no time.
 */
export function sameStart(a: Start, b: Start, t: Pick<Tunables, "eventChange">): boolean {
  if (a.timeKind === "date-only" || b.timeKind === "date-only") {
    return istCalendarDate(new Date(a.startsAt)) === istCalendarDate(new Date(b.startsAt));
  }
  return Math.abs(Date.parse(a.startsAt) - Date.parse(b.startsAt)) < t.eventChange.smallMoveMinutes * 60_000;
}

/** Until when someone can still be on their way to this start: the start itself, or the end of the day when only the day is known. */
export const aheadUntil = (start: Start): number => Date.parse(start.startsAt) + (start.timeKind === "date-only" ? DAY_MS : 0);
