import type { EventTime } from "./app/activity.js";

/** When a start that moved is still the same to someone who plans to go: the rule the server tells members by and the app keeps a reminder by. Zod-free. */

/** A start that moves by less than this is not told, and moves no reminder. */
export const SMALL_MOVE_MINUTES = 15;

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 3_600_000;
const istDay = (at: number): number => Math.floor((at + IST_OFFSET_MS) / DAY_MS);

/** Whether two starts are less than `SMALL_MOVE_MINUTES` apart, or on the same day in India when one of the two has no time. */
export function sameStart(a: EventTime, b: EventTime): boolean {
  const [was, now] = [Date.parse(a.startsAt), Date.parse(b.startsAt)];
  return a.isAllDay || b.isAllDay ? istDay(was) === istDay(now) : Math.abs(was - now) < SMALL_MOVE_MINUTES * 60_000;
}
