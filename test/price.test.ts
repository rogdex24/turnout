import { expect, test } from "bun:test";
import { type ApiEvent, eventSchema } from "@turnout/contract/events";
import { keepTickets, type TicketPrice, ticketPrices } from "@turnout/contract/price";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import type { FetchedItem } from "../src/ingestion/sources/types.js";
import { runSync } from "../src/ingestion/sync.js";
import { siteResponse } from "../src/web/index.js";
import { loadMap } from "../src/web/map/queries.js";
import { memoryDb } from "./helpers.js";

/** "Name 500" on sale, "Name 500 x" sold out. */
const tickets = (...lines: string[]): TicketPrice[] =>
  lines.map((line) => {
    const [, name, price, soldOut] = /^(.*) (\d+)( x)?$/.exec(line)!; // every line below is in that form
    return { name: name!, price: Number(price), sold_out: soldOut !== undefined };
  });
const prices = (...lines: string[]) => ticketPrices(tickets(...lines));

test("no tickets say nothing", () => {
  expect(ticketPrices(undefined)).toBeNull();
  expect(ticketPrices([])).toBeNull();
});

test.each([
  // As District printed them in December 2026.
  [["Female Entry 1999", "Male Entry 2999", "Couple Entry 4499"], "who", "Prices differ", 2999],
  [["Early Bird Male Stag 3999", "Early Bird Couple 6999", "Early Bird Femle Stag 3499"], "who", "Prices differ", 3999],
  [["ROCKSTAR RETURN GIFT GA 799", "ROCKSTAR RETURN GIFT FANPIT 1799", "VIP PRIVATE SEAT 3999", "SUPER FAN PIT 7999"], "range", null, 799],
  [["Entry for 1 0"], "one", null, 0],
  // The men's ticket is gone, and the women's price is still not everybody's.
  [
    ["GA Female 2999", "Weekend Deals: GA Male 3999 x", "VIP Male 4499 x", "Table for 8 Pax 75000", "Pack of 4 15698"],
    "who",
    "Prices differ",
    3999,
  ],
  // Anyone may take the general ticket, so nobody pays more than it.
  [["Ladies 300", "General 500"], "who", "Prices differ", 500],
  [["Ladies 300", "Gents 800", "General 1000"], "who", "Prices differ", 800],
  [["Stag 1500", "Couple 2500"], "who", "Prices differ", 1500],
  [["Male 500", "Female 500", "VIP Male 900", "VIP Female 900"], "range", null, 500],
  [["Male 500", "Female 500"], "one", null, 500],
  [["Male or female stag 500", "VIP 900"], "range", null, 500],
  // Every ticket is for some people only, so its price is no headline.
  [["Female 499"], "who", "See tickets", 499],
  [["Phase 1 Female 499", "Phase 2 Female 699"], "who", "See tickets", 499],
  [["Couple Entry 4499"], "who", "See tickets", null],
  // A price for two or more is never a price for one, and does not hide what one pays.
  [["Couple 2000", "Group of 4 3500"], "who", "See tickets", null],
  [["Regular 600", "Entry for two 1000"], "one", null, 600],
  [["General 500", "Group of 4 400"], "one", null, 500],
  [["Kids 200", "Adult 500"], "one", null, 500],
  [["Under 12 200", "Adult 500", "VIP 900"], "range", null, 500],
  [["Kids 200", "Couple 900"], "who", "Prices differ", null],
  [["Kids workshop 200", "Kids workshop and lunch 400"], "range", null, 200],
  // What is sold out is no longer "from".
  [["Early bird 499 x", "Phase 1 999", "VIP 1999"], "range", null, 999],
  [["Early bird 499 x", "Phase 1 999"], "one", null, 999],
  [["Early bird 499 x", "Phase 1 999 x"], "range", "Sold out", 499],
  [["General 500 x"], "one", "Sold out", 500],
  [["Female 0 x", "Male 500 x"], "who", "Sold out", 500],
  // Someone alone can no longer go for 500.
  [["General 500 x", "Group of 4 1800"], "one", "See tickets", 500],
] as const)("%j: %s, headline words %p, %p for one person", (lines, kind, words, forOne) => {
  expect(prices(...lines)).toMatchObject({ kind, words, forOne });
});

test("only whole words count, and a doubtful name is a plain ticket", () => {
  for (const name of [
    "Mental health circle",
    "Commentary box",
    "Stage side",
    "Entry for 2 days",
    "Pass for 3 nights",
    "Group B seating",
    "Table 5",
    "1 person",
    "Kidney fund",
    "Human library",
    "Duotone print",
    // A number that counts no people.
    "Entry for 7 PM",
    "Entry for 11 AM slot",
    "Ticket for 7:30 PM",
    "Pass for 31 December",
    "Entry for 5 km",
    "Entry for 12 years and above",
    "Season Ticket for 5 Matches",
    "Entry for 2 workshops",
    "Pack of 5 sessions",
    "Table for 7:30 PM",
    "Set of 2 workshops",
    "Day 2 Guest Pass",
    "Phase 2 Guest Entry",
    "Buy 2 drinks, get in",
    "Wine pairing",
    "Repair cafe",
    "Under the stars",
    "Under 5 km run",
    "18 years and above",
  ]) {
    expect([name, prices(`${name} 500`)]).toMatchObject([name, { words: null, forOne: 500, list: false }]);
    expect(prices(`${name} 500`, "VIP 900")?.kind).toBe("range");
  }
  for (const name of [
    "COUPLE",
    "Couples' entry",
    "Pack of 4",
    "Pack of 4 - Phase 1",
    "Table for 10",
    "Admits 2",
    "Entry for 2",
    "Entry for 2 (with dinner)",
    "Entry for 4 friends",
    "Day 2 - Entry for 2",
    "6 pax",
    "Family pass",
    "Duo",
    "Pair pass",
    "Combo of 2",
    "Buy 5 tickets",
    "Buy 2 Get 1",
  ]) {
    expect([name, prices(`${name} 500`)]).toMatchObject([name, { words: "See tickets", forOne: null, list: true }]);
  }
  for (const name of ["Women's entry", "LADIES", "female-only", "Girls"]) expect(prices(`${name} 500`, "Male 900")?.kind).toBe("who");
  for (const name of ["Kids", "Under 12", "Below 5 years", "12 years and below", "Entry for 12 years & below", "Student"]) {
    expect([name, prices(`${name} 200`, "Adult 500")]).toMatchObject([name, { kind: "one", forOne: 500 }]);
  }
});

test("free means anyone can go alone without paying", () => {
  for (const lines of [
    ["Female 0", "Male 500"],
    ["Female 0", "Couple 1000"],
    ["Kids 0", "Adult 500"],
    // Men may pay at the door, and a couple's ticket lets no one in alone.
    ["Ladies Free Entry 0"],
    ["Couple 0"],
    ["Female 0", "Couple 0"],
  ]) {
    expect([lines, prices(...lines)?.isFree]).toEqual([lines, false]);
  }
  expect(prices("Ladies Free Entry 0")?.words).toBe("See tickets");
  expect(prices("RSVP 0", "VIP 500")?.isFree).toBe(true);
  expect(prices("Female 0", "Male 0", "Table for 8 9000")).toMatchObject({ isFree: true, words: null });
  expect(prices("Kids 0")?.isFree).toBe(true);
});

test("a cut list keeps the cheapest ticket of each kind of person, in the source's order", () => {
  const phases = Array.from({ length: 12 }, (_, i) => `Phase ${i + 1} Female ${500 + i}`);
  for (const last of ["Male 3000", "Male 3000 x"]) {
    const kept = keepTickets(tickets(...phases, "Couple 5000", last), 12);
    expect(kept.map((t) => t.name)).toEqual([...phases.slice(0, 10).map((line) => line.slice(0, -4)), "Couple", "Male"]);
    expect(ticketPrices(kept)).toMatchObject({ words: "Prices differ", forOne: 3000 });
  }
});

/** One club night and one general show, put through a sync the way District sends them. */
async function synced() {
  const db = memoryDb();
  const add = (id: string, printed: TicketPrice[] | null, priceMin: number): Record<"district", FetchedItem[]> => ({
    district: [
      {
        id,
        raw: { id, printed, priceMin },
        occurrences: [
          {
            sourceEventId: id,
            sourceSlotId: "1",
            slug: id,
            title: `Night ${id}`,
            description: null,
            timeKind: "timed",
            startsAt: "2026-12-31T13:30:00.000Z",
            endsAt: null,
            venueName: `Hall ${id}`,
            address: null,
            latitude: null,
            longitude: null,
            categories: [],
            tags: [],
            priceMin,
            isFree: priceMin === 0,
            tickets: printed,
            sourceUrl: `https://www.district.in/events/${id}`,
          },
        ],
      },
    ],
  });
  const now = () => new Date("2026-12-28T12:00:00Z");
  const sync = (...of: Parameters<typeof add>) => runSync({ db, now, fetchedBySource: add(...of) });
  const get = async (path: string) => siteResponse(db, new Request(`http://localhost${path}`), now);
  const events = async (query = "") => ((await (await get(`/api/events?limit=50${query}`)).json()) as { events: ApiEvent[] }).events;
  return { db, sync, get, events };
}
const CLUB = tickets("Female Entry 300", "Male Entry 2999", "Couple Entry 4499 x");

test("sync, the API and its filters go by the price for one person, whoever they are", async () => {
  const { db, sync, events } = await synced();
  await sync("club", CLUB, 300);
  const [club] = await events();
  expect(eventSchema.parse(club)).toMatchObject({ price_min: 2999, is_free: false, tickets: CLUB });
  expect(await events("&max_price=500")).toEqual([]);
  expect(await events("&max_price=3000")).toHaveLength(1);
  // What the source said stays as it said it.
  expect(db.query("SELECT src_price_min FROM listing").get()).toEqual({ src_price_min: 300 });

  // The page could not be read this time: the tickets stay, or the women's price would be everyone's until the next run.
  await sync("club", null, 300);
  expect((await events())[0]).toMatchObject({ price_min: 2999, tickets: CLUB });
  // The page was read and lists none.
  await sync("club", [], 700);
  expect((await events())[0]).toMatchObject({ price_min: 700, tickets: [] });

  // A free women's ticket next to a paid one is no free event, whatever the source's lowest price makes of it.
  await sync("club", tickets("Female 0", "Male 500"), 0);
  expect((await events())[0]).toMatchObject({ price_min: 500, is_free: false });
  expect(await events("&free=true")).toEqual([]);
  db.close();
});

test("the site never prints one group's price as everyone's: list, page, JSON-LD and map", async () => {
  const { db, sync, get, events } = await synced();
  const read = async () => {
    const [event] = await events();
    const page = (await (await get(`/e/${event!.id}`)).text()).replaceAll("<!-- -->", ""); // one event was synced
    const list = await (await get("/")).text();
    return {
      card: /class="m-price">([^<]*)</.exec(list)?.[1],
      facts: /<\/p><p>([^<]*)<span class="meta"> · /.exec(page)?.[1],
      tickets: [...page.matchAll(/<li><span>(.*?)<\/span> <span>(.*?)<\/span><\/li>/g)].map((m) => m.slice(1)),
      offers: JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/s.exec(page)![1]!).offers, // every page of an event to come has it
    };
  };
  await sync("club", CLUB, 300);
  const club = await read();
  expect(club.card).toBe("Prices differ");
  expect(club.facts).toBe("Prices differ");
  expect(club.tickets).toEqual([
    ["Female Entry", "₹300"],
    ["Male Entry", "₹2,999"],
    ["Couple Entry", "₹4,499, sold out"],
  ]);
  expect(club.offers.map((o: Record<string, string>) => [o.name, o.price, o.availability])).toEqual([
    ["Female Entry", "300", "https://schema.org/InStock"],
    ["Male Entry", "2999", "https://schema.org/InStock"],
    ["Couple Entry", "4499", "https://schema.org/SoldOut"],
  ]);
  await sync("club", tickets("General 799", "VIP 3999"), 799);
  expect(await read()).toMatchObject({ card: "From ₹799", facts: "From ₹799", tickets: expect.arrayContaining([["VIP", "₹3,999"]]) });
  await sync("club", tickets("General 799"), 799);
  expect(await read()).toMatchObject({ card: "₹799", facts: "₹799" });
  // Whom a lone ticket is for, and that it is gone, is said before anyone sets out.
  await sync("club", tickets("Couple Entry 4499"), 4499);
  expect(await read()).toMatchObject({
    card: "See tickets",
    facts: "See tickets",
    tickets: [["Couple Entry", "₹4,499"]],
  });
  await sync("club", tickets("Ladies Free Entry 0"), 0);
  expect(await read()).toMatchObject({ card: "See tickets" });
  expect(await events("&free=true")).toEqual([]);
  await sync("club", tickets("General 0 x"), 0);
  expect(await read()).toMatchObject({ card: "Sold out", facts: "Sold out", tickets: [["General", "Free, sold out"]] });
  db.close();
});

test("an event whose primary listing names no ticket takes them, and the page that sells them, from another source's listing", async () => {
  const { db, events } = await synced();
  const now = () => new Date("2026-12-28T12:00:00Z");
  const item = (source: string, printed: TicketPrice[]): FetchedItem => ({
    id: source,
    raw: { source, printed },
    occurrences: [
      {
        sourceEventId: source,
        sourceSlotId: "1",
        slug: source,
        title: "Neon Club Night",
        description: null,
        timeKind: "timed",
        startsAt: "2026-12-31T13:30:00.000Z",
        endsAt: null,
        venueName: "Neon Hall",
        address: null,
        latitude: null,
        longitude: null,
        categories: [],
        tags: [],
        priceMin: 300,
        isFree: false,
        tickets: printed,
        sourceUrl: `https://${source}.example/night`,
      },
    ],
  });
  await runSync({ db, now, fetchedBySource: { luma: [item("luma", [])], district: [item("district", CLUB)] } });
  expect(await events()).toMatchObject([
    { source: { name: "district", url: "https://district.example/night" }, price_min: 2999, tickets: CLUB },
  ]);
  expect(await events("&max_price=500")).toEqual([]);
  const { updated_at } = db.query("SELECT updated_at FROM event").get() as { updated_at: string };
  // The same again changes nothing.
  await runSync({
    db,
    now: () => new Date("2026-12-28T13:00:00Z"),
    fetchedBySource: { luma: [item("luma", [])], district: [item("district", CLUB)] },
  });
  expect(db.query("SELECT updated_at FROM event").get()).toEqual({ updated_at });
  db.close();
});

test("the map carries words instead of an amount that is not everyone's", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Exact Hall", area: "other", latitude: 17.4165, longitude: 78.4392 });
  putEvent(db, { id: "club", title: "Club", startsAt: "2026-12-31T13:30:00.000Z", venueId, tickets: CLUB, at: "2026-12-28T12:00:00.000Z" });
  const map = loadMap(db, "2026-12-28T12:00:00.000Z", "2027-01-04T12:00:00.000Z", () => new Date("2026-12-28T12:00:00Z"));
  expect(map.features[0]?.properties.events[0]).toMatchObject({ priceWords: "Prices differ", isFree: false });
  db.close();
});
