import type { ApiEvent } from "@turnout/contract/events";
import { eventFixture } from "./eventFixture";
import {
  ACTIVITIES,
  ANYTHING,
  areasIn,
  bestWithout,
  countOf,
  filterNames,
  type HomeFilters,
  KINDS,
  matching,
  openingFilters,
  options,
  promptsFor,
  sameFilters,
  THIS_WEEKEND,
  TRADE_TAG,
  toggled,
  unknown,
  upcoming,
  WEST,
  weekendRange,
} from "./homeFilters";

// IST wall-clock times as instants. 2026-10-26 is a Monday.
const at = (local: string) => Date.parse(`${local}+05:30`);
const TUESDAY = at("2026-10-27T12:00:00");

let made = 0;
/** An event at this IST time ("2026-10-30T20:00"), or on this day alone, with nothing else known about it. */
function event(starts: string, more: Partial<ApiEvent> = {}): ApiEvent {
  made += 1;
  const dateOnly = !starts.includes("T");
  return eventFixture({
    id: `e${made}`,
    starts_at: dateOnly ? null : new Date(at(`${starts}:00`)).toISOString(),
    starts_at_local: dateOnly ? starts : `${starts}:00+05:30`,
    is_all_day: dateOnly,
    category: "other",
    tags: [],
    price_min: null,
    price_max: null,
    venue: { name: null, area: "other", lat: null, lng: null },
    ...more,
  });
}
const found = (events: ApiEvent[], filters: Partial<HomeFilters>, now = TUESDAY) =>
  matching(upcoming(events, now), { ...ANYTHING, ...filters }, now).map((listed) => listed.event.starts_at_local.slice(0, 16));
const in_ = (area: string) => ({ venue: { name: null, area, lat: null, lng: null } });

describe("weekendRange", () => {
  it.each([
    ["Monday", "2026-10-26T09:00:00", "2026-10-30", "2026-11-01"],
    ["Thursday night", "2026-10-29T23:30:00", "2026-10-30", "2026-11-01"],
    ["Friday", "2026-10-30T10:00:00", "2026-10-30", "2026-11-01"],
    ["Saturday", "2026-10-31T18:00:00", "2026-10-31", "2026-11-01"],
    ["Sunday", "2026-11-01T20:00:00", "2026-11-01", "2026-11-01"],
  ])("on %s it is %s to %s in IST", (_day, local, from, to) => {
    expect(weekendRange(at(local))).toEqual({ from, to });
  });

  it("reads the day in India, not in UTC", () => {
    // 00:30 IST on Friday is still Thursday in UTC.
    expect(weekendRange(at("2026-10-30T00:30:00")).from).toBe("2026-10-30");
    // 01:00 IST on Monday is still Sunday in UTC; it is the next weekend already.
    expect(weekendRange(at("2026-11-02T01:00:00"))).toEqual({ from: "2026-11-06", to: "2026-11-08" });
  });
});

describe("upcoming", () => {
  it("drops what has begun and what cannot be read, keeps a day-long event through its day, and sorts", () => {
    const events = [event("2026-10-28T18:00"), event("2026-10-27T11:00"), event("2026-10-27"), event("2026-10-26"), event("soon")];
    expect(upcoming(events, TUESDAY).map(({ date, hour }) => [date, hour])).toEqual([
      ["2026-10-27", null],
      ["2026-10-28", 18],
    ]);
  });
});

describe("matching", () => {
  it("counts a Friday as the weekend from 5 pm, and Saturday and Sunday whole", () => {
    const events = ["30T16:59", "30T17:00", "31T09:00", "30"].map((time) => event(`2026-10-${time}`));
    events.push(event("2026-11-01"), event("2026-11-02T10:00"));
    expect(found(events, { when: "weekend" })).toEqual(["2026-10-30T17:00", "2026-10-31T09:00", "2026-11-01"]);
  });

  it("knows today, tomorrow, the next 7 days and one day", () => {
    const events = ["2026-10-27T20:00", "2026-10-28T20:00", "2026-11-02T20:00", "2026-11-03T20:00"].map((time) => event(time));
    expect(found(events, { when: "today" })).toEqual(["2026-10-27T20:00"]);
    expect(found(events, { when: "tomorrow" })).toEqual(["2026-10-28T20:00"]);
    expect(found(events, { when: "week" })).toHaveLength(3);
    expect(found(events, { when: "2026-11-03" })).toEqual(["2026-11-03T20:00"]);
    expect(found(events, {})).toHaveLength(4);
  });

  it("splits a day at noon and at 5 pm, and puts a time before 5 am or no time in no part", () => {
    const events = ["04:59", "05:00", "11:59", "12:00", "16:59", "17:00", "23:30"].map((time) => event(`2026-10-28T${time}`));
    events.push(event("2026-10-28"));
    expect(found(events, { part: "morning" }).map((time) => time.slice(11))).toEqual(["05:00", "11:59"]);
    expect(found(events, { part: "afternoon" }).map((time) => time.slice(11))).toEqual(["12:00", "16:59"]);
    expect(found(events, { part: "evening" }).map((time) => time.slice(11))).toEqual(["17:00", "23:30"]);
  });

  it("adds up choices of one field and narrows across fields", () => {
    const events = [
      event("2026-10-28T10:00", { category: "music", ...in_("madhapur") }),
      event("2026-10-28T11:00", { category: "comedy", ...in_("madhapur") }),
      event("2026-10-28T12:00", { category: "music", ...in_("uppal") }),
      event("2026-10-28T13:00", { tags: ["activity:chess"], ...in_("kondapur") }),
    ];
    expect(found(events, { kinds: ["music", "comedy"] })).toHaveLength(3);
    expect(found(events, { kinds: ["music", "chess"], areas: ["madhapur", "kondapur"] })).toEqual(["2026-10-28T10:00", "2026-10-28T13:00"]);
  });

  it("takes free as free, up to ₹500 by the lowest price, and leaves out what lists none", () => {
    const events = [
      event("2026-10-28T10:00", { is_free: true }),
      event("2026-10-28T11:00", { price_min: 500, price_max: 2000 }),
      event("2026-10-28T12:00", { price_min: 501 }),
      event("2026-10-28T13:00"),
      event("2026-10-28T14:00", { price_min: 20, currency: "USD" }),
    ];
    expect(found(events, { price: "free" })).toEqual(["2026-10-28T10:00"]);
    expect(found(events, { price: "low" })).toEqual(["2026-10-28T10:00", "2026-10-28T11:00"]);
    expect(unknown(upcoming(events, TUESDAY), { ...ANYTHING, price: "low" }, "price", TUESDAY)).toBe(1);
  });

  it("goes by the price for one person, and does not call a couples' event unpriced", () => {
    const tickets = (...prices: [string, number][]) => ({ tickets: prices.map(([name, price]) => ({ name, price, sold_out: false })) });
    const events = [
      // As the server sends them: price_min is what lets one person in, whoever they are.
      event("2026-10-28T10:00", { price_min: 900, ...tickets(["Female", 300], ["Male", 900]) }),
      event("2026-10-28T11:00", { price_min: 400, ...tickets(["General", 400], ["Couple", 700]) }),
      event("2026-10-28T12:00", { price_min: null, ...tickets(["Couple", 450]) }),
    ];
    expect(found(events, { price: "low" })).toEqual(["2026-10-28T11:00"]);
    expect(unknown(upcoming(events, TUESDAY), { ...ANYTHING, price: "low" }, "price", TUESDAY)).toBe(0);
  });

  it("keeps what is within 5 km of the person, by the venue's exact point", () => {
    const near = { lat: 17.44, lng: 78.38, exact: true };
    const venue = (lat: number) => ({ venue: { name: null, area: "madhapur", lat, lng: 78.38 } });
    const events = [event("2026-10-28T10:00", venue(17.48)), event("2026-10-28T11:00", venue(17.49)), event("2026-10-28T12:00")];
    expect(found(events, { near })).toEqual(["2026-10-28T10:00"]);
  });
});

it("counts no trade fair, but still lists it apart", () => {
  const events = upcoming([event("2026-10-28T10:00"), event("2026-10-28T11:00", { tags: [TRADE_TAG] })], TUESDAY);
  expect(countOf(events, ANYTHING, TUESDAY)).toBe(1);
  expect(matching(events, ANYTHING, TUESDAY).filter(({ trade }) => trade)).toHaveLength(1);
});

it("offers only options that lead somewhere or are picked, the biggest first, with the count they then have", () => {
  const events = upcoming(
    [
      event("2026-10-28T10:00", { category: "music", ...in_("uppal") }),
      event("2026-10-28T11:00", { category: "music", ...in_("madhapur") }),
      event("2026-10-28T12:00", { category: "music", ...in_("madhapur") }),
      event("2026-10-28T13:00", { category: "film", ...in_("alwal") }),
      event("2026-10-28T14:00", { category: "music" }),
    ],
    TUESDAY,
  );
  const music: HomeFilters = { ...ANYTHING, kinds: ["music"] };
  const pick = (area: string) => ({ ...music, areas: [area] });
  expect([...areasIn(events)].sort()).toEqual(["alwal", "madhapur", "uppal"]);
  expect(options(events, TUESDAY, areasIn(events), ["alwal"], pick)).toEqual([
    { value: "madhapur", count: 2 },
    { value: "uppal", count: 1 },
    { value: "alwal", count: 0 },
  ]);
  for (const { value, count } of options(events, TUESDAY, areasIn(events), [], pick))
    expect(countOf(events, pick(value), TUESDAY)).toBe(count);
  expect(unknown(events, pick("uppal"), "areas", TUESDAY)).toBe(1);
  expect(unknown(events, music, "kinds", TUESDAY)).toBe(0);
});

it("has no kind that is both a category and an activity, because one list holds the two", () => {
  expect(KINDS.filter((kind) => ACTIVITIES.includes(kind))).toEqual([]);
});

describe("openingFilters", () => {
  const nothing = { areas: [], price: "any" } as const;
  const many = (count: number, day: string) => Array.from({ length: count }, () => event(`${day}T10:00`));

  it("opens on this weekend, or on a wider time when little is left of it, and says how little", () => {
    const weekend = upcoming(many(10, "2026-10-31"), TUESDAY);
    expect(openingFilters(weekend, nothing, TUESDAY)).toEqual({ filters: THIS_WEEKEND, few: null });
    const week = upcoming([...many(2, "2026-10-31"), ...many(8, "2026-10-28")], TUESDAY);
    expect(openingFilters(week, nothing, TUESDAY)).toEqual({ filters: { ...ANYTHING, when: "week" }, few: 2 });
    const later = upcoming(many(30, "2026-11-20"), TUESDAY);
    expect(openingFilters(later, nothing, TUESDAY)).toEqual({ filters: ANYTHING, few: 0 });
  });

  it("keeps the area and the price a person picked on another day", () => {
    const events = upcoming(
      Array.from({ length: 12 }, () => event("2026-10-31T10:00", in_("kondapur"))),
      TUESDAY,
    );
    expect(openingFilters(events, { areas: ["kondapur"], price: "any" }, TUESDAY).filters).toEqual({
      ...THIS_WEEKEND,
      areas: ["kondapur"],
    });
  });
});

it("names the one choice that brings the most back, and none when no single one is enough", () => {
  const events = upcoming(
    [event("2026-10-28T10:00", { category: "music" }), event("2026-10-28T11:00"), event("2026-10-31T11:00", { category: "film" })],
    TUESDAY,
  );
  expect(bestWithout(events, { ...ANYTHING, when: "tomorrow", kinds: ["film"] }, TUESDAY)).toEqual({ field: "kinds", count: 2 });
  expect(bestWithout(events, { ...ANYTHING, when: "today", kinds: ["comedy"] }, TUESDAY)).toBeNull();
});

describe("promptsFor", () => {
  const events = upcoming(
    [
      ...Array.from({ length: 3 }, () => event("2026-10-27T20:00")),
      ...Array.from({ length: 3 }, () => event("2026-10-28T20:00")),
      ...Array.from({ length: 2 }, () => event("2026-10-31T20:00", { category: "music", ...in_("kondapur") })),
      ...Array.from({ length: 4 }, () => event("2026-10-31T10:00", { category: "workshop", is_free: true })),
    ],
    TUESDAY,
  );
  const names = (filters: HomeFilters, now = TUESDAY) => promptsFor(events, filters, now).map(({ name }) => name);

  it("shows the first three with 3 events or more that are not on already", () => {
    expect(names(THIS_WEEKEND)).toEqual(["tonight", "afterWork", "cheap"]);
    expect(names({ ...ANYTHING, when: "today", part: "evening" })).toEqual(["afterWork", "cheap", "make"]);
  });

  it("counts what a tap then lists", () => {
    for (const { filters, count } of promptsFor(events, THIS_WEEKEND, TUESDAY)) expect(countOf(events, filters, TUESDAY)).toBe(count);
  });

  it("does not say after work before a Saturday", () => {
    const friday = at("2026-10-30T12:00:00");
    const saturday = upcoming(
      Array.from({ length: 5 }, () => event("2026-10-31T20:00")),
      friday,
    );
    expect(promptsFor(saturday, THIS_WEEKEND, friday).map(({ name }) => name)).not.toContain("afterWork");
  });
});

it("compares choices by what they are, not by order or by where the person stands", () => {
  const place = { lat: 1, lng: 2, exact: true };
  expect(sameFilters({ ...ANYTHING, areas: ["a", "b"] }, { ...ANYTHING, areas: ["b", "a"] })).toBe(true);
  expect(sameFilters({ ...ANYTHING, near: place }, { ...ANYTHING, near: { ...place, lat: 3 } })).toBe(true);
  expect(sameFilters({ ...ANYTHING, near: place }, ANYTHING)).toBe(false);
  expect(toggled(toggled(["a"], "b"), "a")).toEqual(["b"]);
});

it("names the filters in use and never what they are set to", () => {
  expect(filterNames(ANYTHING)).toEqual([]);
  const all: HomeFilters = {
    when: "today",
    part: "evening",
    areas: WEST,
    near: { lat: 1, lng: 2, exact: true },
    kinds: ["music"],
    price: "low",
  };
  expect(filterNames(all)).toEqual(["when", "part", "area", "near", "kind", "price"]);
});
