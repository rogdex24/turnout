import { findBreak } from "@turnout/contract/holidays";
import { findTag } from "@turnout/contract/tags";
import { areaLabel } from "@/model/eventList";
import { formatEventDay, parseLocal } from "@/model/eventTime";
import { type Field, type HomeFilters, isWest, LOW_PRICE, NEAR_RADIUS_KM, type Part, type Price } from "@/model/homeFilters";
import { holiday as holidayCopy } from "./holiday";

const count = (events: number) => (events === 1 ? "1 event" : `${events} events`);

/** The filter sheet, and a choice of filters in words. */
export const filterCopy = {
  title: "Filters",
  when: "When",
  part: "Time of day",
  where: "Where",
  kind: "Kind",
  price: "Price",
  whens: { today: "Today", tomorrow: "Tomorrow", weekend: "This weekend", week: "Next 7 days", any: "Any date" } as Record<string, string>,
  pickDay: "Pick a day",
  parts: { morning: "Morning", afternoon: "Afternoon", evening: "Evening" } satisfies Record<Part, string>,
  partHours: { morning: "before 12", afternoon: "12 to 5", evening: "after 5" } satisfies Record<Part, string>,
  prices: { any: "Any", free: "Free", low: `Up to ₹${LOW_PRICE}` } satisfies Record<Price, string>,
  near: "Near me",
  nearSub: `Within ${NEAR_RADIUS_KM} km`,
  anywhere: "Anywhere",
  west: "Around Kondapur and Gachibowli",
  anything: "Anything",
  kinds: {
    community: "Meetups and talks",
    music: "Music",
    workshop: "Workshops",
    sports: "Sport and games",
    theatre: "Plays",
    film: "Films",
    comedy: "Comedy",
    nightlife: "Clubs and nightlife",
    food: "Food",
    kids: "Kids",
  } as Record<string, string>,
  moreExactly: "More exactly",
  none: "None",
  noPrice: (events: number) =>
    `${count(events)} ${events === 1 ? "doesn't list a price, so it's" : "don't list a price, so they're"} left out.`,
  noArea: (events: number) =>
    `${count(events)} ${events === 1 ? "doesn't" : "don't"} say which area. See ${events === 1 ? "it" : "them"} under Anywhere.`,
  noKind: (events: number) =>
    `${count(events)} ${events === 1 ? "isn't" : "aren't"} sorted by kind yet. See ${events === 1 ? "it" : "them"} under Anything.`,
  option: (label: string, events: number) => `${label}, ${events === 0 ? "no events" : count(events)}`,
  clear: "Clear all",
  show: (events: number) => (events === 0 ? "No events" : `Show ${count(events)}`),
} as const;

export const isDay = (when: string) => parseLocal(when) !== null;

/** "This weekend", "Tonight", "Sat 12 Dec", "Next 7 days, evenings", "Sankranti break". */
export function whenWords({ when, part }: Pick<HomeFilters, "when" | "part">): string {
  const holiday = findBreak(when);
  const base = isDay(when) ? formatEventDay(when) : holiday ? holidayCopy.name(holiday.name) : (filterCopy.whens[when] ?? when);
  if (part === null) return base;
  if (when === "today") return part === "evening" ? "Tonight" : `This ${part}`;
  return when === "tomorrow" || isDay(when) ? `${base} ${part}` : `${base}, ${part}s`;
}

const joined = (words: string[]) =>
  words.length < 2 ? (words[0] ?? "") : `${words.slice(0, -1).join(", ")} and ${words[words.length - 1]}`;

/** "anywhere", "near you", "in Kondapur and Madhapur", "in 4 areas". */
export function whereWords({ areas, near }: Pick<HomeFilters, "areas" | "near">): string {
  if (near !== null) return "near you";
  if (areas.length === 0) return "anywhere";
  if (isWest(areas)) return "around Kondapur and Gachibowli";
  return areas.length > 2 ? `in ${areas.length} areas` : `in ${joined(areas.map((area) => areaLabel(area) ?? area))}`;
}

export const kindLabel = (kind: string) => filterCopy.kinds[kind] ?? findTag("activity", kind)?.label ?? kind;

export const kindWords = ({ kinds }: Pick<HomeFilters, "kinds">) => joined(kinds.map(kindLabel));

/** One field of a choice, as the sheet words it. */
export function fieldWords(filters: HomeFilters, field: Field): string {
  if (field === "when") return whenWords({ when: filters.when, part: null });
  if (field === "part") return filters.part === null ? "" : filterCopy.parts[filters.part];
  if (field === "kinds") return kindWords(filters);
  if (field === "price") return filterCopy.prices[filters.price];
  const where = whereWords(filters);
  return where.startsWith("in ") ? where.slice(3) : where.charAt(0).toUpperCase() + where.slice(1);
}
