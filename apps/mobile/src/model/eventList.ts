import type { ApiEvent } from "@turnout/contract/events";
import { parseLocal } from "./eventTime";

/**
 * What a list of events is filtered by, as `/api/events` takes it: dates are IST days (YYYY-MM-DD), each tag facet one slug, and
 * `organiser` an organiser id. A field left out is not filtered on. Plain strings and numbers only, so the object is a stable query key.
 */
export interface EventFilters {
  area?: string;
  from?: string;
  to?: string;
  activity?: string;
  audience?: string;
  skill?: string;
  language?: string;
  setting?: string;
  access?: string;
  organiser?: string;
  newcomer_friendly?: "1";
  /** Around a point, in degrees, within this many km. `time` keeps the soonest first; the server's own order would be the nearest first. */
  lat?: number;
  lng?: number;
  radius_km?: number;
  sort?: "time";
}

const IST_OFFSET_MS = 5.5 * 3_600_000;
const DAY_MS = 86_400_000;

/** Today's calendar date in India as `YYYY-MM-DD`, whatever zone the phone is set to. */
export function istDate(now: number): string {
  return new Date(now + IST_OFFSET_MS).toISOString().slice(0, 10);
}

export interface DayGroup {
  /** `YYYY-MM-DD`, as written in `starts_at_local`. */
  date: string;
  relative: "today" | "tomorrow" | null;
  events: ApiEvent[];
}

/** Groups events by the day the server wrote, soonest first. An event whose time cannot be read is left out, not guessed. */
export function dayGroups(events: readonly ApiEvent[], now: number): DayGroup[] {
  const today = istDate(now);
  const tomorrow = istDate(now + DAY_MS);
  const readable = events.filter((event) => parseLocal(event.starts_at_local) !== null);
  const sorted = [...readable].sort((a, b) => (a.starts_at_local < b.starts_at_local ? -1 : a.starts_at_local > b.starts_at_local ? 1 : 0));
  const groups: DayGroup[] = [];
  for (const event of sorted) {
    const date = event.starts_at_local.slice(0, 10);
    const last = groups[groups.length - 1];
    if (last?.date === date) {
      last.events.push(event);
    } else {
      groups.push({ date, relative: date === today ? "today" : date === tomorrow ? "tomorrow" : null, events: [event] });
    }
  }
  return groups;
}

export type ListItem =
  | { kind: "day"; key: string; date: string; relative: DayGroup["relative"]; count: number }
  | { kind: "featured"; key: string; event: ApiEvent }
  | { kind: "tiles"; key: string; events: [ApiEvent] | [ApiEvent, ApiEvent] };

/** Events as tiles, two to a row, in the order given. */
export function tileRows(events: readonly ApiEvent[]): Extract<ListItem, { kind: "tiles" }>[] {
  const rows: Extract<ListItem, { kind: "tiles" }>[] = [];
  for (let i = 0; i < events.length; i += 2) {
    const a = events[i] as ApiEvent;
    const b = events[i + 1];
    rows.push({ kind: "tiles", key: `tiles-${a.id}`, events: b ? [a, b] : [a] });
  }
  return rows;
}

/** The flat rows of the list: a day label, the one featured ticket card (the soonest event), then tiles two to a row. */
export function listItems(groups: readonly DayGroup[]): ListItem[] {
  const items: ListItem[] = [];
  let featured = false;
  for (const group of groups) {
    items.push({ kind: "day", key: `day-${group.date}`, date: group.date, relative: group.relative, count: group.events.length });
    let rest = group.events;
    const first = group.events[0];
    if (!featured && first) {
      featured = true;
      items.push({ kind: "featured", key: `featured-${first.id}`, event: first });
      rest = group.events.slice(1);
    }
    items.push(...tileRows(rest));
  }
  return items;
}

/** The events of every loaded page in order, without a repeat if the catalogue moved between two pages. */
export function mergePages(pages: readonly { events: readonly ApiEvent[] }[]): ApiEvent[] {
  const seen = new Set<string>();
  const merged: ApiEvent[] = [];
  for (const page of pages) {
    for (const event of page.events) {
      if (seen.has(event.id)) continue;
      seen.add(event.id);
      merged.push(event);
    }
  }
  return merged;
}

/** "hitec-city" as "Hitec City", the way the server labels it in the areas list. */
export function areaLabel(slug: string): string {
  return slug
    .split("-")
    .map((word) => (word ? word[0]?.toUpperCase() + word.slice(1) : word))
    .join(" ");
}
