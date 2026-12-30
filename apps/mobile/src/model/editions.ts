import { type Edition, type EditionItem, editionTitle } from "@turnout/contract/editions";
import { istDate } from "./eventList";
import { ANYTHING, type HomeFilters, type Kept, sameFilters, sameSet, upcoming, weekendRange, weekRange } from "./homeFilters";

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

/** Whether an edition's days touch the chosen time. Home opens on this weekend, the next 7 days or any date; no other time has picks. */
function onTime({ first_day, last_day }: Edition, when: HomeFilters["when"], now: number): boolean {
  if (when !== "weekend" && when !== "week") return when === "any";
  const { from, to } = when === "weekend" ? weekendRange(now) : weekRange(now);
  return first_day <= to && last_day >= from;
}

/**
 * The cards Home shows: the first weekly edition and the collections in the chosen time, while nothing else is chosen. A kind, an area, a
 * price, a time of day or Near me is a question of the person's own, and picks do not answer it. `remembered` is the area and the price
 * Home opened on today: nobody asked for those now, and they would hide the picks for good.
 */
export function homeEditions(editions: readonly Edition[], filters: HomeFilters, remembered: Kept, now: number): EditionCardFacts[] {
  const asked = {
    ...filters,
    when: "any",
    areas: sameSet(filters.areas, remembered.areas) ? [] : filters.areas,
    price: filters.price === remembered.price ? "any" : filters.price,
  };
  if (!sameFilters(asked, ANYTHING)) return [];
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
