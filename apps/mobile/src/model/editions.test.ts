import type { Edition } from "@turnout/contract/editions";
import { duringBreak, holidayCard, homeBreak, homeEditions, itemsToCome } from "./editions";
import { eventFixture } from "./eventFixture";
import { ANYTHING, countOf, type HomeFilters, type Kept, THIS_WEEKEND, TRADE_TAG, upcoming } from "./homeFilters";

const at = (local: string) => Date.parse(`${local}:00+05:30`);
const NOW = at("2026-10-30T09:00");
const pick = (id: string, local: string) => ({
  line: "A made-up line.",
  event: eventFixture({ id, starts_at_local: `${local}:00+05:30` }),
});
const editionFixture = (overrides: Partial<Edition> = {}): Edition => ({
  slug: "weekend-2026-10-30",
  url: "https://example.com/picks/weekend-2026-10-30",
  kind: "weekly",
  title: null,
  intro: null,
  first_day: "2026-10-30",
  last_day: "2026-11-01",
  picked: 5,
  items: [
    pick("monsoon-theory", "2026-10-30T20:00"),
    pick("biryani-wars", "2026-10-31T19:30"),
    pick("telugu-standup", "2026-10-31T21:00"),
    pick("open-mic", "2026-11-01T18:00"),
    pick("jazz-night", "2026-11-01T20:30"),
  ],
  ...overrides,
});
const ids = (now: number) => itemsToCome(editionFixture(), now).map((item) => item.event.id);
const titles = (now: number, filters = THIS_WEEKEND, remembered: Kept = ANYTHING) =>
  homeEditions([editionFixture()], filters, remembered, now).map((card) => card.title);

describe("itemsToCome", () => {
  it("drops a pick once it has started and has none after the last day", () => {
    expect(ids(NOW)).toHaveLength(5);
    expect(ids(at("2026-10-31T19:30"))).toEqual(["telugu-standup", "open-mic", "jazz-night"]);
    expect(ids(at("2026-11-02T00:01"))).toEqual([]);
  });
});

describe("homeEditions", () => {
  it("counts the title again as picks start", () => {
    expect(titles(NOW)).toEqual(["Five for the weekend"]);
    expect(titles(at("2026-10-31T19:30"))).toEqual(["Three for the weekend"]);
    expect(titles(at("2026-11-01T21:00"))).toEqual([]);
  });

  it("shows on every time that holds the weekend, and never beside a choice of the person's own", () => {
    for (const when of ["weekend", "week", "any"]) expect(titles(NOW, { ...ANYTHING, when })).toHaveLength(1);
    for (const change of [
      { when: "today" },
      { when: "2026-10-31" },
      { part: "evening" as const },
      { areas: ["madhapur"] },
      { kinds: ["music"] },
      { price: "free" as const },
      { near: { lat: 17.4, lng: 78.4, exact: true } },
    ]) {
      expect(titles(NOW, { ...ANYTHING, ...change })).toEqual([]);
    }
  });

  it("has one weekly edition, first, and then the collections", () => {
    const older = editionFixture({ slug: "older" });
    const cards = homeEditions(
      [editionFixture({ slug: "festival-of-lamps", kind: "collection", title: "Festival of lamps" }), editionFixture(), older],
      ANYTHING,
      ANYTHING,
      NOW,
    );
    expect(cards.map((card) => card.slug)).toEqual(["weekend-2026-10-30", "festival-of-lamps"]);
  });

  it("shows an edition only on a time that has one of its days", () => {
    const later = editionFixture({
      slug: "festival-of-lamps",
      kind: "collection",
      title: "Festival of lamps",
      first_day: "2026-11-20",
      last_day: "2026-11-22",
      items: [pick("lamps", "2026-11-20T18:00")],
    });
    const slugs = (when: string, now = NOW) =>
      homeEditions([editionFixture(), later], { ...ANYTHING, when }, ANYTHING, now).map((card) => card.slug);
    expect(slugs("weekend")).toEqual(["weekend-2026-10-30"]);
    expect(slugs("week")).toEqual(["weekend-2026-10-30"]);
    expect(slugs("any")).toEqual(["weekend-2026-10-30", "festival-of-lamps"]);
    expect(slugs("week", at("2026-11-14T09:00"))).toEqual(["festival-of-lamps"]);
    expect(slugs("week", at("2026-11-13T09:00"))).toEqual([]);
  });

  it("shows a collection for the coming holiday break on every time Home opens on, from 14 days before", () => {
    const kites = editionFixture({
      slug: "kite-days",
      kind: "collection",
      title: "Kite days",
      first_day: "2027-01-14",
      last_day: "2027-01-17",
      items: [pick("kites", "2027-01-14T11:00")],
    });
    const slugs = (local: string, when: string, edition = kites) =>
      homeEditions([edition], { ...ANYTHING, when }, ANYTHING, at(local)).map((card) => card.slug);
    for (const when of ["weekend", "week", "any"]) expect(slugs("2027-01-02T09:00", when)).toEqual(["kite-days"]);
    expect(slugs("2027-01-02T09:00", "today")).toEqual([]);
    expect(slugs("2026-12-30T23:59", "weekend")).toEqual([]);
    expect(slugs("2027-01-02T09:00", "weekend", { ...kites, kind: "weekly" })).toEqual([]);
    expect(slugs("2027-01-02T09:00", "weekend", { ...kites, first_day: "2027-01-18", last_day: "2027-01-19" })).toEqual([]);
  });

  it("is not hidden by the area and the price Home remembers, and still by others", () => {
    const remembered: Kept = { areas: ["kondapur", "gachibowli"], price: "low" };
    const opened = { ...THIS_WEEKEND, ...remembered };
    expect(titles(NOW, opened, remembered)).toHaveLength(1);
    expect(titles(NOW, { ...opened, areas: [] }, remembered)).toHaveLength(1);
    expect(titles(NOW, { ...opened, areas: ["madhapur"] }, remembered)).toEqual([]);
    expect(titles(NOW, { ...opened, price: "free" }, remembered)).toEqual([]);
    expect(titles(NOW, { ...opened, kinds: ["music"] }, remembered)).toEqual([]);
  });
});

describe("homeBreak", () => {
  const event = (id: string, local: string, tags: string[] = []) => eventFixture({ id, tags, starts_at_local: `${local}:00+05:30` });
  const EVENTS = [
    event("before", "2027-01-13T19:00"),
    event("kites", "2027-01-14T11:00"),
    event("comedy", "2027-01-15T19:30"),
    event("songs", "2027-01-16T19:00"),
    event("talk", "2027-01-17T18:00"),
    event("fair", "2027-01-16T10:00", [TRADE_TAG]),
    event("after", "2027-01-18T19:00"),
  ];
  const SANKRANTI = "sankranti-2027";
  const card = (
    local: string,
    { events = EVENTS, filters = ANYTHING, remembered = ANYTHING as Kept, cards = [] as ReturnType<typeof homeEditions> } = {},
  ) => homeBreak(upcoming(events, at(local)), cards, filters, remembered, at(local));

  it("shows from 14 days before until fewer than three are left", () => {
    expect(card("2026-12-30T23:59")).toBeNull();
    expect(card("2026-12-31T00:00")).toBe(SANKRANTI);
    expect(card("2027-01-14T11:00")).toBe(SANKRANTI);
    expect(card("2027-01-15T19:30")).toBeNull();
    expect(card("2027-01-18T00:00")).toBeNull();
  });

  it("counts neither trade fairs nor the days around it", () => {
    const few = EVENTS.filter(({ id }) => id !== "kites" && id !== "talk");
    expect(card("2027-01-02T09:00", { events: few })).toBeNull();
  });

  it("shows only while Home is as it opens", () => {
    const now = "2027-01-02T09:00";
    for (const when of ["weekend", "week", "any"]) expect(card(now, { filters: { ...ANYTHING, when } })).toBe(SANKRANTI);
    const own: Partial<HomeFilters>[] = [
      { when: "today" },
      { when: SANKRANTI },
      { part: "evening" },
      { areas: ["madhapur"] },
      { kinds: ["music"] },
    ];
    for (const change of own) expect(card(now, { filters: { ...ANYTHING, ...change } })).toBeNull();
    const remembered: Kept = { areas: ["kondapur"], price: "low" };
    expect(card(now, { filters: { ...THIS_WEEKEND, ...remembered }, remembered })).toBe(SANKRANTI);
  });

  it("does not offer the list that is on screen already", () => {
    const saturday = "2027-03-27T09:00";
    const weekend = ["a", "b", "c"].map((id) => event(id, "2027-03-27T19:00"));
    expect(card(saturday, { events: weekend, filters: THIS_WEEKEND })).toBeNull();
    expect(card(saturday, { events: weekend })).toBeNull();
    expect(card(saturday, { events: [...weekend, event("later", "2027-04-20T19:00")] })).toBe("good-friday-2027");
    // Home opened on an area it remembers, and the break is for the whole city.
    const remembered: Kept = { areas: ["nowhere-near"], price: "any" };
    expect(card(saturday, { events: weekend, filters: { ...THIS_WEEKEND, ...remembered }, remembered })).toBe("good-friday-2027");
  });

  it("leaves its place to a collection with a day in the break, and to no other card", () => {
    const now = "2027-01-02T09:00";
    const facts = { slug: "kite-days", title: "Kite days", weekly: false, first_day: "2027-01-13", last_day: "2027-01-15" };
    expect(card(now, { cards: [facts] })).toBeNull();
    expect(card(now, { cards: [{ ...facts, weekly: true }] })).toBe(SANKRANTI);
    expect(card(now, { cards: [{ ...facts, last_day: "2027-01-13" }] })).toBe(SANKRANTI);
  });

  it("says what a tap lists, and starts today once the break has begun", () => {
    const facts = (local: string) => holidayCard(SANKRANTI, upcoming(EVENTS, at(local)), at(local));
    expect(facts("2027-01-02T09:00")).toEqual({ slug: SANKRANTI, name: "Sankranti", count: 4, from: "2027-01-14", to: "2027-01-17" });
    expect(facts("2027-01-16T09:00")).toMatchObject({ count: 2, from: "2027-01-16" });
    expect(countOf(upcoming(EVENTS, at("2027-01-16T09:00")), duringBreak(SANKRANTI), at("2027-01-16T09:00"))).toBe(2);
    expect(facts("2027-01-18T00:00")).toBeNull();
    expect(holidayCard(null, [], NOW)).toBeNull();
  });
});
