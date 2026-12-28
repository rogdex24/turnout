import { type Edition, type EditionItem, editionTitle } from "@turnout/contract/editions";
import { istDate } from "./eventList";
import { ANYTHING, type HomeFilters, sameFilters, upcoming } from "./homeFilters";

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

/** The times that hold the weekend. Home opens on one of them. */
const WITH_WEEKEND = ["weekend", "week", "any"];

/**
 * The cards Home shows: the first weekly edition and the collections, while nothing but such a time is chosen. A kind, an area, a price,
 * a time of day or Near me is a question of the person's own, and picks do not answer it.
 */
export function homeEditions(editions: readonly Edition[], filters: HomeFilters, now: number): EditionCardFacts[] {
  if (!WITH_WEEKEND.includes(filters.when) || !sameFilters({ ...filters, when: "any" }, ANYTHING)) return [];
  const cards = editions.flatMap((edition) => {
    const count = itemsToCome(edition, now).length;
    if (count === 0) return [];
    const { slug, kind, first_day, last_day } = edition;
    return [{ slug, title: editionTitle(edition, count), weekly: kind === "weekly", first_day, last_day }];
  });
  const weekly = cards.find((card) => card.weekly);
  return [...(weekly ? [weekly] : []), ...cards.filter((card) => !card.weekly)];
}
