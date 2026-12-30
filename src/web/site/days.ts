import { addDaysToDate, formatIstDay, istCalendarDate, startOfDayIst, tonightBoundsIst } from "../../utils/time.js";
import type { ListingEntry } from "../types.js";

export interface DayGroup {
  /** The IST date (YYYY-MM-DD). */
  day: string;
  /** "Tonight" or "Today", "Tomorrow", or the date itself. */
  name: string;
  /** "Saturday 2 January", when the name does not say it. */
  date: string | null;
  entries: ListingEntry[];
}

/** Entries in the order of their start, by IST day. Today is "Tonight" when everything left in it is known to start from 5 pm. */
export function groupByDay(entries: ListingEntry[], now: Date): DayGroup[] {
  const today = istCalendarDate(now);
  const evening = tonightBoundsIst(now).fromIso;
  const days = new Map<string, ListingEntry[]>();
  for (const entry of entries) {
    const day = istCalendarDate(new Date(entry.row.startsAt));
    days.set(day, [...(days.get(day) ?? []), entry]);
  }
  return [...days].map(([day, group]) => {
    const date = formatIstDay(startOfDayIst(day));
    if (day === today) {
      const tonight = group.every(({ row }) => row.timeKind === "timed" && row.startsAt >= evening);
      return { day, name: tonight ? "Tonight" : "Today", date, entries: group };
    }
    if (day === addDaysToDate(today, 1)) return { day, name: "Tomorrow", date, entries: group };
    return { day, name: date, date: null, entries: group };
  });
}
