import { CATEGORIES } from "@turnout/contract/category";
import type { ApiEvent } from "@turnout/contract/events";
import { findBreak } from "@turnout/contract/holidays";
import { TAGS } from "@turnout/contract/tags";
import { haversineMetres, type Point } from "./distance";
import { istDate } from "./eventList";
import { eventStarted, parseLocal } from "./eventTime";

/** The person's own place, rounded. `exact` is false when the phone's reading is too rough to print a distance from. */
export interface NearPlace extends Point {
  exact: boolean;
}

export const WHENS = ["today", "tomorrow", "weekend", "week", "any"] as const;
/** One of `WHENS`, the slug of a holiday break, or one IST day as `YYYY-MM-DD`. */
export type When = string;

export const PARTS = ["morning", "afternoon", "evening"] as const;
export type Part = (typeof PARTS)[number];

export const PRICES = ["any", "free", "low"] as const;
export type Price = (typeof PRICES)[number];
/** "Up to" this many rupees. */
export const LOW_PRICE = 500;

/** What Home is filtered by. Choices inside one field add up (this kind or that one), and the fields narrow each other. */
export interface HomeFilters {
  when: When;
  part: Part | null;
  /** Area slugs, none for anywhere. Never set together with `near`. */
  areas: readonly string[];
  /** Near me: where the person is. */
  near: NearPlace | null;
  /** Category and activity slugs, none for anything. The two vocabularies share no slug (`homeFilters.test.ts`). */
  kinds: readonly string[];
  price: Price;
}

export const ANYTHING: HomeFilters = { when: "any", part: null, areas: [], near: null, kinds: [], price: "any" };
/** What Home opens on when enough is on. */
export const THIS_WEEKEND: HomeFilters = { ...ANYTHING, when: "weekend" };

/** How far "near me" reaches. */
export const NEAR_RADIUS_KM = 5;
/** Home opens on a wider time when the weekend has fewer events than this left. */
export const ENOUGH = 10;

/** Kondapur, Gachibowli and the three areas between them, as people there name the place. */
export const WEST: readonly string[] = ["hitec-city", "madhapur", "gachibowli", "financial-district", "kondapur"];

const DAY_MS = 86_400_000;
const IST_OFFSET_MS = 5.5 * 3_600_000;
const FRIDAY = 5;
/** A Friday belongs to the weekend from this hour. It is also where the evening starts. */
const EVENING = 17;

const istWeekday = (now: number) => new Date(now + IST_OFFSET_MS).getUTCDay();

/** This weekend in India as IST days, Friday to Sunday. From Friday to Sunday it starts today; earlier in the week it is the coming one. */
export function weekendRange(now: number): { from: string; to: string } {
  const weekday = istWeekday(now);
  // Days from today to this weekend's Sunday: 0 on Sunday, 1 on Saturday, ... 6 on Monday.
  const toSunday = (7 - weekday) % 7;
  const fromOffset = weekday === 0 || weekday >= FRIDAY ? 0 : FRIDAY - weekday;
  return { from: istDate(now + fromOffset * DAY_MS), to: istDate(now + toSunday * DAY_MS) };
}

/** The next 7 days, today included. */
export const weekRange = (now: number): { from: string; to: string } => ({ from: istDate(now), to: istDate(now + 6 * DAY_MS) });

/** An event with what the filters read, worked out once. */
export interface Listed {
  event: ApiEvent;
  date: string;
  /** The hour it starts, or null when the source gave only a date. */
  hour: number | null;
  /** A trade fair, a job drive or a sale. Listed apart, at the end. */
  trade: boolean;
}

export const TRADE_TAG = "audience:trade";

/** The events still to come, soonest first. One with only a date stays through its day. One whose time cannot be read is left out. */
export function upcoming(events: readonly ApiEvent[], now: number): Listed[] {
  const today = istDate(now);
  return events
    .flatMap((event) => {
      const time = parseLocal(event.starts_at_local);
      if (time === null) return [];
      const date = event.starts_at_local.slice(0, 10);
      if (time.dateOnly ? date < today : eventStarted(event, now)) return [];
      return [{ event, date, hour: time.dateOnly ? null : time.hour, trade: event.tags.includes(TRADE_TAG) }];
    })
    .sort((a, b) => (a.event.starts_at_local < b.event.starts_at_local ? -1 : a.event.starts_at_local > b.event.starts_at_local ? 1 : 0));
}

function inWhen(when: When, now: number): (listed: Listed) => boolean {
  if (when === "any") return () => true;
  if (when === "weekend") {
    const { from, to } = weekendRange(now);
    const friday = istWeekday(Date.parse(`${from}T12:00:00+05:30`)) === FRIDAY ? from : null;
    return ({ date, hour }) => date >= from && date <= to && (date !== friday || (hour !== null && hour >= EVENING));
  }
  if (when === "week") {
    const { from, to } = weekRange(now);
    return ({ date }) => date >= from && date <= to;
  }
  const holiday = findBreak(when);
  if (holiday) return ({ date }) => date >= holiday.first_day && date <= holiday.last_day;
  const day = when === "today" ? istDate(now) : when === "tomorrow" ? istDate(now + DAY_MS) : when;
  return ({ date }) => date === day;
}

/** Before 5 am it is no part of a day: most of those times are a source's placeholder. */
function partOf(hour: number | null): Part | null {
  if (hour === null || hour < 5) return null;
  return hour < 12 ? "morning" : hour < EVENING ? "afternoon" : "evening";
}

/** The server works `price_min` out from the tickets with `ticketPrices`, so this and its `max_price` cannot disagree. */
const lowest = ({ is_free, price_min, price_max }: ApiEvent): number | null => (is_free ? 0 : (price_min ?? price_max));

function inPrice(price: Price, event: ApiEvent): boolean {
  if (price === "any") return true;
  if (price === "free") return event.is_free;
  const from = lowest(event);
  return from !== null && from <= LOW_PRICE && (event.is_free || event.currency === "INR");
}

const isKind = (event: ApiEvent, kind: string) => event.category === kind || event.tags.includes(`activity:${kind}`);

function within(near: Point, { venue }: ApiEvent): boolean {
  return venue.lat !== null && venue.lng !== null && haversineMetres(near, { lat: venue.lat, lng: venue.lng }) <= NEAR_RADIUS_KM * 1000;
}

/** What these filters leave, trade fairs and the like included: `Listed.trade` tells them apart. */
export function matching(events: readonly Listed[], filters: HomeFilters, now: number): Listed[] {
  const onTime = inWhen(filters.when, now);
  const { part, areas, near, kinds, price } = filters;
  return events.filter(
    (listed) =>
      onTime(listed) &&
      (part === null || partOf(listed.hour) === part) &&
      (areas.length === 0 || areas.includes(listed.event.venue.area)) &&
      (near === null || within(near, listed.event)) &&
      (kinds.length === 0 || kinds.some((kind) => isKind(listed.event, kind))) &&
      inPrice(price, listed.event),
  );
}

/** How many events these filters list. Every number on Home and in the sheet comes from here, so no two can disagree. */
export function countOf(events: readonly Listed[], filters: HomeFilters, now: number): number {
  return matching(events, filters, now).filter(({ trade }) => !trade).length;
}

/** What the kinds are picked from: the categories, then the activities. "Other" is no kind, it means we do not know. */
export const KINDS: readonly string[] = CATEGORIES.filter((category) => category !== "other");
export const ACTIVITIES: readonly string[] = TAGS.filter((tag) => tag.facet === "activity").map((tag) => tag.slug);

export interface Option {
  value: string;
  count: number;
}

/** The options that lead somewhere with the other filters kept, or are picked already. The biggest first. */
export function options(
  events: readonly Listed[],
  now: number,
  values: Iterable<string>,
  picked: readonly string[],
  pick: (value: string) => HomeFilters,
): Option[] {
  return [...values]
    .map((value) => ({ value, count: countOf(events, pick(value), now) }))
    .filter(({ value, count }) => count > 0 || picked.includes(value))
    .sort((a, b) => b.count - a.count);
}

/** The areas that have an event at all. "Other" is no area, it means we do not know. */
export const areasIn = (events: readonly Listed[]) =>
  new Set(events.map(({ event }) => event.venue.area).filter((area) => area !== "other"));

/** How many events a filter leaves out because the source did not say: no area, no kind or no price. */
export function unknown(events: readonly Listed[], filters: HomeFilters, field: "areas" | "kinds" | "price", now: number): number {
  const missing = ({ event }: Listed) =>
    field === "areas"
      ? event.venue.area === "other"
      : field === "kinds"
        ? event.category === "other" && !event.tags.some((tag) => tag.startsWith("activity:"))
        : lowest(event) === null && !event.tickets?.length;
  return matching(events, { ...filters, [field]: ANYTHING[field], ...(field === "areas" ? { near: null } : {}) }, now).filter(
    (listed) => !listed.trade && missing(listed),
  ).length;
}

export const toggled = (list: readonly string[], value: string): string[] =>
  list.includes(value) ? list.filter((entry) => entry !== value) : [...list, value];

export const sameSet = (a: readonly string[], b: readonly string[]) => a.length === b.length && a.every((entry) => b.includes(entry));

/** Exactly the areas around Kondapur and Gachibowli. */
export const isWest = (areas: readonly string[]) => sameSet(areas, WEST);

/** The same choice. Near me is the same choice wherever the person is. */
export function sameFilters(a: HomeFilters, b: HomeFilters): boolean {
  return (
    a.when === b.when &&
    a.part === b.part &&
    a.price === b.price &&
    (a.near === null) === (b.near === null) &&
    sameSet(a.areas, b.areas) &&
    sameSet(a.kinds, b.kinds)
  );
}

/** What Home remembers: people live somewhere and have a budget. When and Kind start fresh each day. */
export type Kept = Pick<HomeFilters, "areas" | "price">;

/** Home's own choice: this weekend, or a wider time when there is little left of it. `few` is then what the weekend has. */
export function openingFilters(events: readonly Listed[], kept: Kept, now: number): { filters: HomeFilters; few: number | null } {
  const at = (when: When): HomeFilters => ({ ...ANYTHING, ...kept, when });
  const weekend = countOf(events, at("weekend"), now);
  if (weekend >= ENOUGH) return { filters: at("weekend"), few: null };
  return { filters: at(countOf(events, at("week"), now) >= ENOUGH ? "week" : "any"), few: weekend };
}

export type Field = "when" | "part" | "where" | "kinds" | "price";

/** `filters` without one field. */
export function without(filters: HomeFilters, field: Field): HomeFilters {
  if (field === "where") return { ...filters, areas: [], near: null };
  return { ...filters, [field]: ANYTHING[field] };
}

/** Nothing matches: the one field to let go of that gives the most, or null when no single one helps. */
export function bestWithout(events: readonly Listed[], filters: HomeFilters, now: number): { field: Field; count: number } | null {
  const fields: Field[] = ["kinds", "part", "price", "where", "when"];
  let best: { field: Field; count: number } | null = null;
  for (const field of fields) {
    const count = countOf(events, without(filters, field), now);
    if (count > (best?.count ?? 0)) best = { field, count };
  }
  return best;
}

/** The names of the filters in use, for usage data. Never what one is set to: an area or a place says where the person is. */
export function filterNames({ when, part, areas, near, kinds, price }: HomeFilters): string[] {
  const on = {
    when: when !== "any",
    part: part !== null,
    area: areas.length > 0,
    near: near !== null,
    kind: kinds.length > 0,
    price: price !== "any",
  };
  return Object.entries(on).flatMap(([name, used]) => (used ? [name] : []));
}

/** Words a person would say, over filters the sheet has. The words are in `copy/home.ts`. The same for everyone. */
const PROMPTS = {
  tonight: { ...ANYTHING, when: "today", part: "evening" },
  afterWork: { ...ANYTHING, when: "tomorrow", part: "evening" },
  west: { ...THIS_WEEKEND, areas: WEST },
  cheap: { ...THIS_WEEKEND, price: "low" },
  nightOut: { ...THIS_WEEKEND, part: "evening", kinds: ["music", "comedy", "theatre", "nightlife"] },
  make: { ...THIS_WEEKEND, kinds: ["workshop"] },
} satisfies Record<string, HomeFilters>;
export type PromptName = keyof typeof PROMPTS;

export interface Prompt {
  name: PromptName;
  filters: HomeFilters;
  count: number;
}

const PROMPTS_SHOWN = 3;
/** A prompt over fewer events than this would be a dead end. */
const PROMPT_MIN = 3;

/** The first few prompts that lead somewhere and are not what is on already. */
export function promptsFor(events: readonly Listed[], filters: HomeFilters, now: number): Prompt[] {
  const tomorrow = istWeekday(now + DAY_MS);
  return (Object.entries(PROMPTS) as [PromptName, HomeFilters][])
    .filter(([name, wanted]) => !sameFilters(wanted, filters) && (name !== "afterWork" || (tomorrow >= 1 && tomorrow <= FRIDAY)))
    .map(([name, wanted]) => ({ name, filters: wanted, count: countOf(events, wanted, now) }))
    .filter(({ count }) => count >= PROMPT_MIN)
    .slice(0, PROMPTS_SHOWN);
}
