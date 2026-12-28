import type { ApiEvent } from "@turnout/contract/events";
import type { EditionCardFacts, HolidayCardFacts } from "./editions";
import { type DayGroup, dayGroups, tileRows } from "./eventList";
import type { Listed, Prompt } from "./homeFilters";

export type HomeItem =
  | { kind: "day"; key: string; date: string; relative: DayGroup["relative"]; count: number }
  | { kind: "empty"; key: "empty" }
  | { kind: "edition"; key: string; edition: EditionCardFacts }
  | { kind: "holiday"; key: string; holiday: HolidayCardFacts }
  | { kind: "featured"; key: string; event: ApiEvent }
  /** `places`: the way to the places is its last row, or all there is of it. */
  | { kind: "prompts"; key: "prompts"; prompts: Prompt[]; places: boolean }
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

/** With this many cards or fewer the list is short, and the way to the places stands in it on its own. */
const SHORT_LIST = 6;

export interface HomeListOptions {
  now: number;
  prompts: Prompt[];
  /** There are enough places for a way to them. */
  places?: boolean;
  /** The picks (`homeEditions`). */
  editions?: readonly EditionCardFacts[];
  /** The holiday break (`homeBreak`). */
  holiday?: HolidayCardFacts | null;
  /** The cards whose events at the same time and place are shown. */
  opened: ReadonlySet<string>;
  tradeOpen: boolean;
}

/** Home's rows: the weekly picks, the soonest event as the ticket, the prompts, the other picks and the holiday break, then tiles by day, and the trade fairs and the like behind one row at the end. */
export function homeItems(
  listed: readonly Listed[],
  { now, prompts, places = false, editions = [], holiday = null, opened, tradeOpen }: HomeListOptions,
) {
  const events = listed.filter(({ trade }) => !trade).map(({ event }) => event);
  const trade = listed.filter((entry) => entry.trade).map(({ event }) => event);
  const { shown, hidden } = folded(events, opened);
  const counts = new Map(dayGroups(events, now).map((group) => [group.date, group.events.length]));
  // Counted with the cards folded, so opening one never takes the row away.
  const alone = places && folded(events, new Set()).shown.length <= SHORT_LIST;
  const promptRow: HomeItem[] = prompts.length > 0 || alone ? [{ kind: "prompts", key: "prompts", prompts, places }] : [];

  const slip = (edition: EditionCardFacts): HomeItem => ({ kind: "edition", key: `edition-${edition.slug}`, edition });
  const others = editions.filter((edition) => !edition.weekly).map(slip);
  const holidayRow: HomeItem[] = holiday ? [{ kind: "holiday", key: `holiday-${holiday.slug}`, holiday }] : [];

  const items: HomeItem[] = [];
  if (shown.length === 0) items.push({ kind: "empty", key: "empty" }, ...promptRow, ...others, ...holidayRow);
  else items.push(...editions.filter((edition) => edition.weekly).map(slip));
  dayGroups(shown, now).forEach((group, index) => {
    const { date, relative } = group;
    items.push({ kind: "day", key: `day-${date}`, date, relative, count: counts.get(date) ?? group.events.length });
    const [first, ...rest] = group.events;
    if (index > 0 || !first) {
      items.push(...tileRows(group.events));
      return;
    }
    items.push({ kind: "featured", key: `featured-${first.id}`, event: first }, ...promptRow, ...others, ...holidayRow, ...tileRows(rest));
  });
  if (trade.length > 0) {
    items.push({ kind: "trade", key: "trade", count: trade.length, open: tradeOpen });
    if (tradeOpen) items.push(...tileRows(trade).map((row) => ({ ...row, key: `trade-${row.key}`, dated: true })));
  }
  return { items, hidden };
}
