import { sameStart } from "@turnout/contract/eventStart";
import type { ApiEvent } from "@turnout/contract/events";
import { dayOnly } from "./eventTime";
import { istDay, istTime } from "./planTime";

/** "When will you leave?": which times are offered, and what the card shows. All instants are in ms. */

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** A quarter hour in India is one in UTC too, so rounding needs no zone. */
export const LEAVE_STEP = 15 * MINUTE;
const NEAREST = 15 * MINUTE;
const BY_DEFAULT = 45 * MINUTE;
const FURTHEST = 4 * HOUR;

const down = (at: number) => Math.floor(at / LEAVE_STEP) * LEAVE_STEP;

/** What the person agreed to, and the start they agreed it for. That start stays as it was, so small moves add up, as on the server. */
export interface Leave {
  start: number;
  at: number;
}

/**
 * Whether a time still stands for an event that now starts at `start`: the server tells nobody of a move this small, so the phone keeps
 * the reminder too. `isAllDay`: the listing has lost its clock time.
 */
export function leaveHolds(leave: Leave, start: number, isAllDay = false): boolean {
  const time = (ms: number, allDay: boolean) => ({ startsAt: new Date(ms).toISOString(), isAllDay: allDay });
  return sameStart(time(leave.start, false), time(start, isAllDay)) && (isAllDay || leave.at < start);
}

/**
 * The start someone can leave for, or null: only the day is known, or the event goes on past noon of the next day. A party that ends at
 * five in the morning is still one evening. A time already set for this start holds when the listing gains such an end later, or keeps
 * the day and loses the clock time: then the start they agreed it for still counts.
 */
export function leaveStart(
  event: Pick<ApiEvent, "is_all_day" | "starts_at" | "starts_at_local" | "ends_at">,
  stored?: Leave,
): number | null {
  const start = Date.parse(event.starts_at ?? event.starts_at_local);
  if (Number.isNaN(start)) return null;
  const holds = stored !== undefined && leaveHolds(stored, start, event.is_all_day);
  if (event.is_all_day && holds) return stored.start;
  if (dayOnly(event)) return null;
  if (holds) return start;
  const nextNoon = Date.parse(`${event.starts_at_local.slice(0, 10)}T00:00:00+05:30`) + 36 * HOUR;
  return Date.parse(event.ends_at ?? "") >= nextNoon ? null : start;
}

/** Every quarter hour from 4 hours to 15 minutes before the start, earliest first. */
export function leaveSlots(start: number): number[] {
  const first = -down(-(start - FURTHEST));
  const count = (down(start - NEAREST) - first) / LEAVE_STEP + 1;
  return Array.from({ length: count }, (_, i) => first + i * LEAVE_STEP);
}

/** 45 minutes before the start, on the quarter hour at or before that. */
export const defaultLeave = (start: number): number => down(start - BY_DEFAULT);

export interface LeaveRange {
  earliest: number;
  latest: number;
}

/** The times that can still be chosen, or null when the last of them has passed. */
export function leaveRange(start: number, now: number): LeaveRange | null {
  const ahead = leaveSlots(start).filter((at) => at > now);
  const [earliest] = ahead;
  const latest = ahead.at(-1);
  return earliest === undefined || latest === undefined ? null : { earliest, latest };
}

export const clampLeave = (at: number, { earliest, latest }: LeaveRange): number => Math.min(latest, Math.max(earliest, at));

/** `was`: the start the person had set a time for, when it has moved since. */
export type LeaveCard = { kind: "ask"; was: number | null } | { kind: "set"; at: number };

/** What the card shows, or null for no card. A time that has come is not asked about again. */
export function leaveCard(start: number | null, stored: Leave | undefined, now: number): LeaveCard | null {
  if (start === null) return null;
  if (stored && leaveHolds(stored, start)) return stored.at > now ? { kind: "set", at: stored.at } : null;
  return leaveRange(start, now) ? { kind: "ask", was: stored?.start ?? null } : null;
}

export interface LeaveWords {
  /** "7:15 PM" */
  time: string;
  /** "Fri 30 Oct", for an event so soon after midnight that people may leave the day before. */
  day: string | null;
}

export function leaveWords(at: number, start: number): LeaveWords {
  const day = (ms: number) => istDay(new Date(ms).toISOString());
  return { time: istTime(new Date(at).toISOString()), day: day(start - FURTHEST) === day(start) ? null : day(at) };
}
