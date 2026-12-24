import { type EventTimes, eventEndsAt } from "./review.js";
import type { Tunables } from "./tunables.js";

type Times = Pick<Tunables, "review" | "hostNamesLeadHours">;

/** A member can say they are going alone until the event ends. */
export function goingAloneOpen(event: EventTimes, now: Date, t: Pick<Tunables, "review">): boolean {
  return now.getTime() < eventEndsAt(event, t).getTime();
}

/** The host's team sees the first names (tell_host only) from `hostNamesLeadHours` before the start until the event ends. */
export function hostNamesVisible(event: EventTimes, now: Date, t: Times): boolean {
  return Date.parse(event.startsAt) - t.hostNamesLeadHours * 3_600_000 <= now.getTime() && goingAloneOpen(event, now, t);
}
