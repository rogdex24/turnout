import type { Edition } from "@turnout/contract/editions";
import { homeEditions, itemsToCome } from "./editions";
import { eventFixture } from "./eventFixture";
import { ANYTHING, THIS_WEEKEND } from "./homeFilters";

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
const titles = (now: number, filters = THIS_WEEKEND) => homeEditions([editionFixture()], filters, now).map((card) => card.title);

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
      NOW,
    );
    expect(cards.map((card) => card.slug)).toEqual(["weekend-2026-10-30", "festival-of-lamps"]);
  });
});
