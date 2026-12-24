import type { ApiEvent } from "@turnout/contract/events";
import { type DayGroup, dayGroups, tileRows } from "./eventList";
import type { Listed, Prompt } from "./homeFilters";

export type HomeItem =
  | { kind: "day"; key: string; date: string; relative: DayGroup["relative"]; count: number }
  | { kind: "empty"; key: "empty" }
  | { kind: "featured"; key: string; event: ApiEvent }
  | { kind: "prompts"; key: "prompts"; prompts: Prompt[] }
  | { kind: "tiles"; key: string; events: [ApiEvent] | [ApiEvent, ApiEvent]; dated?: boolean }
  | { kind: "trade"; key: "trade"; count: number; open: boolean };

/**
 * Events at one venue that start at the same time are one card, the first of them, because one organiser can list thirty tables of the
 * same afternoon. `hidden` says how many stand behind each card. A card whose id is in `opened` shows them all.
 */
export function folded(events: readonly ApiEvent[], opened: ReadonlySet<string>): { shown: ApiEvent[]; hidden: Map<string, number> } {
  const first = new Map<string, string>();
  const hidden = new Map<string, number>();
  const shown = events.filter((event) => {
    if (event.venue.name === null || event.is_all_day) return true;
    const place = `${event.venue.name}|${event.venue.area}|${event.starts_at_local}`;
    const card = first.get(place);
    if (card === undefined) {
      first.set(place, event.id);
      return true;
    }
    if (opened.has(card)) return true;
    hidden.set(card, (hidden.get(card) ?? 0) + 1);
    return false;
  });
  return { shown, hidden };
}

export interface HomeListOptions {
  now: number;
  prompts: Prompt[];
  /** The cards whose events at the same time and place are shown. */
  opened: ReadonlySet<string>;
  tradeOpen: boolean;
}

/** Home's rows: the soonest event as the ticket, the prompts, then tiles by day, and the trade fairs and the like behind one row at the end. */
export function homeItems(listed: readonly Listed[], { now, prompts, opened, tradeOpen }: HomeListOptions) {
  const events = listed.filter(({ trade }) => !trade).map(({ event }) => event);
  const trade = listed.filter((entry) => entry.trade).map(({ event }) => event);
  const { shown, hidden } = folded(events, opened);
  const counts = new Map(dayGroups(events, now).map((group) => [group.date, group.events.length]));
  const promptRow: HomeItem[] = prompts.length > 0 ? [{ kind: "prompts", key: "prompts", prompts }] : [];

  const items: HomeItem[] = [];
  if (shown.length === 0) items.push({ kind: "empty", key: "empty" }, ...promptRow);
  dayGroups(shown, now).forEach((group, index) => {
    const { date, relative } = group;
    items.push({ kind: "day", key: `day-${date}`, date, relative, count: counts.get(date) ?? group.events.length });
    const [first, ...rest] = group.events;
    if (index > 0 || !first) {
      items.push(...tileRows(group.events));
      return;
    }
    items.push({ kind: "featured", key: `featured-${first.id}`, event: first }, ...promptRow, ...tileRows(rest));
  });
  if (trade.length > 0) {
    items.push({ kind: "trade", key: "trade", count: trade.length, open: tradeOpen });
    if (tradeOpen) items.push(...tileRows(trade).map((row) => ({ ...row, key: `trade-${row.key}`, dated: true })));
  }
  return { items, hidden };
}
