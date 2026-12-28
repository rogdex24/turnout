import { eventFixture } from "./eventFixture";
import { ANYTHING, TRADE_TAG, upcoming } from "./homeFilters";
import { folded, homeItems } from "./homeList";

const NOW = Date.parse("2026-10-30T09:00:00+05:30");
const at = (id: string, local: string, name: string) =>
  eventFixture({ id, starts_at_local: `${local}:00+05:30`, venue: { name, area: "banjara-hills", lat: null, lng: null } });
const EVENTS = [
  eventFixture(),
  at("biryani-wars", "2026-10-31T19:30", "Ravindra Bharathi"),
  at("telugu-standup", "2026-10-31T21:00", "The Moonshine Project"),
  at("open-mic", "2026-11-01T18:00", "Lamakaan"),
  at("jazz-night", "2026-11-01T20:30", "The Lawn"),
];
const NOTHING_OPEN: ReadonlySet<string> = new Set();
const prompts = [{ name: "tonight" as const, filters: ANYTHING, count: 3 }];
const options = { now: NOW, prompts, opened: NOTHING_OPEN, tradeOpen: false };

describe("homeItems", () => {
  it("puts the soonest event on the ticket, the prompts under it, then tiles by day", () => {
    const { items } = homeItems(upcoming(EVENTS, NOW), options);
    expect(items.map((item) => item.key)).toEqual([
      "day-2026-10-30",
      "featured-monsoon-theory",
      "prompts",
      "day-2026-10-31",
      "tiles-biryani-wars",
      "day-2026-11-01",
      "tiles-open-mic",
    ]);
    expect(items[0]).toMatchObject({ relative: "today", count: 1 });
  });

  it("puts the weekly picks over the first day and a collection after the prompts, and only the collection on an empty list", () => {
    const card = { title: "", first_day: "2026-10-30", last_day: "2026-11-01" };
    const editions = [
      { ...card, slug: "weekend", weekly: true },
      { ...card, slug: "lamps", weekly: false },
    ];
    const { items } = homeItems(upcoming(EVENTS, NOW), { ...options, editions });
    expect(items.slice(0, 5).map((item) => item.key)).toEqual([
      "edition-weekend",
      "day-2026-10-30",
      "featured-monsoon-theory",
      "prompts",
      "edition-lamps",
    ]);
    expect(homeItems([], { ...options, editions }).items.map((item) => item.key)).toEqual(["empty", "prompts", "edition-lamps"]);
  });

  it("puts the holiday break after the prompts and the other picks, and under an empty list too", () => {
    const holiday = { slug: "sankranti-2027", name: "Sankranti", count: 6, from: "2027-01-14", to: "2027-01-17" };
    const lamps = { slug: "lamps", title: "", weekly: false, first_day: "2026-10-30", last_day: "2026-11-01" };
    const { items } = homeItems(upcoming(EVENTS, NOW), { ...options, editions: [lamps], holiday });
    expect(items.slice(2, 5).map((item) => item.key)).toEqual(["prompts", "edition-lamps", "holiday-sankranti-2027"]);
    expect(homeItems([], { ...options, holiday }).items.map((item) => item.kind)).toEqual(["empty", "prompts", "holiday"]);
  });

  it("says so when nothing matches, and still offers the prompts", () => {
    expect(homeItems([], options).items.map((item) => item.kind)).toEqual(["empty", "prompts"]);
  });

  it("puts the way to the places in the prompts' card, and on its own only where the list is short", () => {
    const row = (events: typeof EVENTS, over: object) => {
      const { items } = homeItems(upcoming(events, NOW), { ...options, places: true, ...over });
      return items.find((item) => item.kind === "prompts");
    };
    const many = [16, 17, 18].map((hour) => at(`later-${hour}`, `2026-11-02T${hour}:00`, "The Lawn"));
    expect(row([...EVENTS, ...many], {})).toMatchObject({ prompts, places: true });
    expect(row([...EVENTS, ...many], { prompts: [] })).toBeUndefined();
    expect(row(EVENTS, { prompts: [] })).toMatchObject({ prompts: [], places: true });
    expect(row([], { prompts: [] })).toMatchObject({ places: true });
    expect(row([], { prompts: [], places: false })).toBeUndefined();
    // Two more tables of one afternoon stand behind its card. Bringing them out keeps the row.
    const tables = [1, 2, 3].map((n) => at(`table-${n}`, "2026-11-02T16:00", "The Lawn"));
    expect(row([...EVENTS, ...tables], { prompts: [], opened: new Set(["table-1"]) })).toMatchObject({ places: true });
  });

  it("keeps trade fairs behind one row, and lists them with their dates once it is open", () => {
    const fair = eventFixture({ id: "fair", tags: [TRADE_TAG] });
    const listed = upcoming([...EVENTS, fair], NOW);
    expect(homeItems(listed, options).items.at(-1)).toEqual({ kind: "trade", key: "trade", count: 1, open: false });
    expect(homeItems(listed, { ...options, tradeOpen: true }).items.at(-1)).toMatchObject({ key: "trade-tiles-fair", dated: true });
  });

  it("counts every event of a day, also the ones behind a card", () => {
    const twins = ["a", "b", "c"].map((id) => eventFixture({ id }));
    const { items, hidden } = homeItems(upcoming(twins, NOW), options);
    expect(items[0]).toMatchObject({ kind: "day", count: 3 });
    expect(hidden.get("a")).toBe(2);
    expect(homeItems(upcoming(twins, NOW), { ...options, opened: new Set(["a"]) }).items.at(-1)).toMatchObject({
      kind: "tiles",
      events: [{ id: "b" }, { id: "c" }],
    });
  });
});

it("folds only events with the same venue and the same start time", () => {
  const venue = { name: "Phoenix Arena", area: "hitec-city", lat: null, lng: null };
  const events = [
    eventFixture({ id: "a", venue }),
    eventFixture({ id: "b", venue, starts_at_local: "2026-10-30T21:00:00+05:30" }),
    eventFixture({ id: "c", venue: { ...venue, name: null } }),
    eventFixture({ id: "d", venue: { ...venue, name: null } }),
    eventFixture({ id: "e", venue, is_all_day: true }),
  ];
  expect(folded(events, NOTHING_OPEN).shown).toHaveLength(5);
});
