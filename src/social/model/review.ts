import { addDaysToDate, DAY_MS, istCalendarDate, startOfDayIst } from "../../utils/time.js";
import type { Tunables } from "./tunables.js";

/** The times of an event the review rules read. A date-only event is stored at IST midnight of its day. */
export interface EventTimes {
  startsAt: string;
  endsAt: string | null;
  timeKind: "timed" | "date-only";
}

/**
 * When an event is over: its end time, the end of its IST day when it has only a date, or a fixed length after a timed start. An
 * end before the start is a source's mistake and counts as none.
 */
export function eventEndsAt(event: EventTimes, t: Pick<Tunables, "review">): Date {
  const start = Date.parse(event.startsAt);
  if (event.endsAt !== null && Date.parse(event.endsAt) > start) return new Date(event.endsAt);
  return new Date(event.timeKind === "date-only" ? start + DAY_MS : start + t.review.assumedDurationHours * 3_600_000);
}

/** The last instant a review can be written or edited. */
export function reviewClosesAt(event: EventTimes, t: Pick<Tunables, "review">): Date {
  return new Date(eventEndsAt(event, t).getTime() + t.review.windowDays * DAY_MS);
}

/** "I went" is possible once the event has started. */
export function canSayAttended(event: EventTimes, now: Date): boolean {
  return Date.parse(event.startsAt) <= now.getTime();
}

export type ReviewWindow = "open" | "not_ended" | "closed";

/** Whether a review can be written now: after the event ends and before the window closes. */
export function reviewWindow(event: EventTimes, now: Date, t: Pick<Tunables, "review">): ReviewWindow {
  if (now.getTime() < eventEndsAt(event, t).getTime()) return "not_ended";
  return now.getTime() < reviewClosesAt(event, t).getTime() ? "open" : "closed";
}

/** The review request is due at `requestHourIst` on the IST day after the event's last day. */
export function reviewRequestAt(event: EventTimes, t: Pick<Tunables, "review">): Date {
  // The last instant inside the event, so an end at exactly midnight counts as the day before.
  const lastDay = istCalendarDate(new Date(eventEndsAt(event, t).getTime() - 1));
  return new Date(Date.parse(startOfDayIst(addDaysToDate(lastDay, 1))) + t.review.requestHourIst * 3_600_000);
}

/** A request goes out from its due time until the review window closes. */
export function reviewRequestDue(event: EventTimes, now: Date, t: Pick<Tunables, "review">): boolean {
  return reviewRequestAt(event, t).getTime() <= now.getTime() && now.getTime() < reviewClosesAt(event, t).getTime();
}
