import { type Edition, type EditionItem, editionTitle } from "@turnout/contract/editions";
import { breakDays, comingBreak, findBreak } from "@turnout/contract/holidays";
import { istDate } from "./eventList";
import {
  ANYTHING,
  countOf,
  type HomeFilters,
  type Kept,
  type Listed,
  matching,
  sameFilters,
  sameSet,
  upcoming,
  weekendRange,
  weekRange,
} from "./homeFilters";

/** The picks still to come, in their order. The saved copy of an edition is older than the clock, so the phone counts again. */
export function itemsToCome(edition: Edition, now: number): EditionItem[] {
  if (edition.last_day < istDate(now)) return [];
  const events = edition.items.map((item) => item.event);
  const toCome = new Set(upcoming(events, now).map(({ event }) => event.id));
  return edition.items.filter((item) => toCome.has(item.event.id));
}

export interface EditionCardFacts {
  slug: string;
  title: string;
  weekly: boolean;
  first_day: string;
  last_day: string;
}

/**
 * Home as it opens: on this weekend, the next 7 days or any date, with nothing else chosen. A kind, an area, a price, a time of day or Near
 * me is a question of the person's own, and a card does not answer it. `remembered` is the area and the price Home opened on today: nobody
 * asked for those now, and they would hide the cards for good.
 */
function asOpened(filters: HomeFilters, remembered: Kept): boolean {
  const asked = {
    ...filters,
    when: "any",
    areas: sameSet(filters.areas, remembered.areas) ? [] : filters.areas,
    price: filters.price === remembered.price ? "any" : filters.price,
  };
  return ["weekend", "week", "any"].includes(filters.when) && sameFilters(asked, ANYTHING);
}

/** Home speaks of a holiday break from this many days before it, with its own card or a collection's. */
const HOLIDAY_DAYS_AHEAD = 14;
/** The holiday card needs this many events. */
const HOLIDAY_MIN = 3;

const touches = ({ first_day, last_day }: Pick<Edition, "first_day" | "last_day">, { from, to }: { from: string; to: string }) =>
  first_day <= to && last_day >= from;

/** Whether an edition's days touch the chosen time, one that `asOpened` takes. A collection for the coming break is there on all of them. */
function onTime(edition: Edition, when: HomeFilters["when"], now: number): boolean {
  if (when === "any" || touches(edition, when === "weekend" ? weekendRange(now) : weekRange(now))) return true;
  const next = edition.kind === "collection" ? comingBreak(now, HOLIDAY_DAYS_AHEAD) : null;
  return next !== null && touches(edition, breakDays(next, now));
}

/** The cards Home shows: the first weekly edition and the collections in the chosen time, while Home is as it opens. */
export function homeEditions(editions: readonly Edition[], filters: HomeFilters, remembered: Kept, now: number): EditionCardFacts[] {
  if (!asOpened(filters, remembered)) return [];
  const cards = editions.flatMap((edition) => {
    if (!onTime(edition, filters.when, now)) return [];
    const count = itemsToCome(edition, now).length;
    if (count === 0) return [];
    const { slug, kind, first_day, last_day } = edition;
    return [{ slug, title: editionTitle(edition, count), weekly: kind === "weekly", first_day, last_day }];
  });
  const weekly = cards.find((card) => card.weekly);
  return [...(weekly ? [weekly] : []), ...cards.filter((card) => !card.weekly)];
}

/** What a tap on the holiday card chooses. The whole city, so the list holds what the card counted. */
export const duringBreak = (slug: string): HomeFilters => ({ ...ANYTHING, when: slug });

/** The break Home has a card for, or null: a collection's card with a day in the break stands in its place, or its events are the list already. */
export function homeBreak(
  events: readonly Listed[],
  cards: readonly EditionCardFacts[],
  filters: HomeFilters,
  remembered: Kept,
  now: number,
): string | null {
  const next = comingBreak(now, HOLIDAY_DAYS_AHEAD);
  if (next === null || !asOpened(filters, remembered)) return null;
  const days = breakDays(next, now);
  if (cards.some((card) => !card.weekly && touches(card, days))) return null;
  const listed = (by: HomeFilters) => matching(events, by, now).filter(({ trade }) => !trade);
  const during = listed(duringBreak(next.slug));
  const shown = listed(filters);
  if (shown.length === during.length && shown.every((entry, index) => entry === during[index])) return null;
  return during.length >= HOLIDAY_MIN ? next.slug : null;
}

export interface HolidayCardFacts {
  slug: string;
  name: string;
  count: number;
  from: string;
  to: string;
}

/** The card of a break as it is now. Null once nothing is left of it. */
export function holidayCard(slug: string | null, events: readonly Listed[], now: number): HolidayCardFacts | null {
  const holiday = slug === null ? null : findBreak(slug);
  if (holiday === null) return null;
  const count = countOf(events, duringBreak(holiday.slug), now);
  return count === 0 ? null : { slug: holiday.slug, name: holiday.name, count, ...breakDays(holiday, now) };
}
