import { formatEventDay, formatEventShort, formatEventTime, formatEventWhen } from "./eventTime";

/** The server sends instants in UTC. People here read Indian time (UTC+5:30, no daylight saving), whatever zone the phone is in. */
const IST_OFFSET_MS = 330 * 60_000;

/** The instant as `YYYY-MM-DDTHH:mm` on the Indian clock, the shape the `formatShow*` functions read. Null for a value that is not a time. */
export function toIstLocal(instant: string): string | null {
  const ms = Date.parse(instant);
  if (Number.isNaN(ms)) return null;
  return new Date(ms + IST_OFFSET_MS).toISOString().slice(0, 16);
}

function through(instant: string, format: (local: string) => string | null): string {
  const local = toIstLocal(instant);
  return local === null ? "" : (format(local) ?? "");
}

/** "Sat 31 Oct, 7:00 PM" */
export const istWhen = (instant: string): string => through(instant, formatEventWhen);
/** "Sat 31 Oct" */
export const istDay = (instant: string): string => through(instant, formatEventDay);
/** "7:00 PM" */
export const istTime = (instant: string): string => through(instant, formatEventTime);
/** "Fri 7:00 PM", for a moment within the week. */
export const istShort = (instant: string): string => through(instant, formatEventShort);

/** How many days ago a moment was, by the Indian calendar: 0 today, 1 yesterday. Never below 0, for a phone whose clock is behind. */
export const daysSince = (instant: string, now: number): number => {
  const day = (ms: number) => Math.floor((ms + IST_OFFSET_MS) / 86_400_000);
  return Math.max(0, day(now) - day(Date.parse(instant)));
};

/**
 * The day of the event in India, when someone may be standing at the door: from midnight of the start's day until the end. With no end
 * to go by, or one that is before the start, it is the start's day, and 3 hours from a start late at night.
 */
export function isEventDay(event: { starts_at_local: string; ends_at: string | null }, now: number): boolean {
  const today = toIstLocal(new Date(now).toISOString())?.slice(0, 10) ?? "";
  const day = event.starts_at_local.slice(0, 10);
  const start = Date.parse(event.starts_at_local);
  const end = event.ends_at === null ? Number.NaN : Date.parse(event.ends_at);
  if (end > start) return today >= day && now < end;
  // A day with no time reads as midnight UTC, still well inside the day.
  return today === day || (now >= start && now < start + 3 * 60 * 60_000);
}

/** From the reveal on, the group's names, photos and cafe are the server's to send. Before it, the app shows a count and nothing else. */
export function isRevealed(now: Date, revealAt: string): boolean {
  const reveal = Date.parse(revealAt);
  return !Number.isNaN(reveal) && now.getTime() >= reveal;
}

/** Whether a moment has passed. An unreadable one counts as not passed. */
export function hasPassed(now: Date, instant: string): boolean {
  const ms = Date.parse(instant);
  return !Number.isNaN(ms) && now.getTime() >= ms;
}

/** A moment as people say it: "4:00 PM" when it falls on today's Indian date, else "Sat 4:00 PM". */
export function istClock(instant: string, now: Date): string {
  return istDay(instant) === istDay(now.toISOString()) ? istTime(instant) : istShort(instant);
}

const REVEAL_BEFORE_SHOW_MS = 3 * 60 * 60_000;

/** When the names and the cafe open for a show that starts at `startsAt`: 3 hours before. The server's own `revealAt` wins once there is a group. */
export function revealFor(startsAt: string): string | null {
  const ms = Date.parse(startsAt);
  return Number.isNaN(ms) ? null : new Date(ms - REVEAL_BEFORE_SHOW_MS).toISOString();
}
