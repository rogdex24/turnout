import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { createEdition, saveEdition, setEditionState } from "../src/catalog/edition.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { type PutEvent, putEvent } from "../src/ingestion/putEvent.js";
import { siteResponse } from "../src/web/index.js";
import { readFilters } from "../src/web/queries.js";
import { groupByDay } from "../src/web/site/days.js";
import type { ListingEntry } from "../src/web/types.js";
import { listingHref } from "../src/web/viewLinks.js";
import { memoryDb } from "./helpers.js";

/** The front page and the pages like it: quick choices, filters in words, days, pictures, and what an empty one says. */

/** Wednesday 30 December 2026, 4 pm in Hyderabad. */
const NOW = new Date("2026-12-30T10:30:00.000Z");
const ist = (local: string) => new Date(`${local}:00+05:30`).toISOString();

function list(db: Database, id: string, event: Partial<PutEvent> & { startsAt: string }): void {
  const area = event.area ?? "madhapur";
  const venueId = resolveVenueId(db, { name: `Hall ${area}`, area });
  putEvent(db, { id, title: `Title ${id}`, venueId, venueName: `Hall ${area}`, area, category: "comedy", at: NOW.toISOString(), ...event });
}

const answer = (db: Database, path: string, now = NOW) => siteResponse(db, new Request(`http://localhost${path}`), () => now);
const read = async (db: Database, path: string, now = NOW) => (await answer(db, path, now).text()).replaceAll("<!-- -->", "");
const shown = (html: string) => [...html.matchAll(/<h3><a href="\/e\/([^"]+)">/g)].map((match) => match[1]);
const chips = (html: string) =>
  Object.fromEntries(
    [...html.matchAll(/<a class="pill" href="([^"]*)"><span class="sr-only">Remove <\/span>([^<]*)/g)].map((match) => [
      match[2],
      match[1]!.replaceAll("&amp;", "&"), // the pattern has two groups
    ]),
  );
const current = (html: string) => [...html.matchAll(/<a class="pill" href="[^"]*" aria-current="page">([^<]*)/g)].map((match) => match[1]);

describe("the days", () => {
  const entry = (local: string, timeKind = "timed") => ({ row: { startsAt: ist(local), timeKind }, moreDates: 0 }) as ListingEntry;
  const names = (now: string, ...entries: ListingEntry[]) => groupByDay(entries, new Date(ist(now))).map(({ name }) => name);

  test("turn at midnight in India, not in London", () => {
    const events = [entry("2026-12-31T00:01"), entry("2026-12-31T23:59"), entry("2027-01-01T00:01"), entry("2027-01-02T19:00")];
    expect(names("2026-12-30T23:59", ...events)).toEqual(["Tomorrow", "Friday 1 January", "Saturday 2 January"]);
    expect(names("2026-12-31T00:01", ...events)).toEqual(["Today", "Tomorrow", "Saturday 2 January"]);
  });

  test("today is tonight only when all that is left is known to start from 5 pm", () => {
    const now = "2026-12-30T16:00";
    expect(names(now, entry("2026-12-30T17:00"), entry("2026-12-30T21:00"))).toEqual(["Tonight"]);
    expect(names(now, entry("2026-12-30T16:59"), entry("2026-12-30T21:00"))).toEqual(["Today"]);
    expect(names(now, entry("2026-12-30T00:00", "date-only"), entry("2026-12-30T21:00"))).toEqual(["Today"]);
  });
});

describe("a row", () => {
  test("has the time, the place, the price and the kind, and leaves out what is not known", async () => {
    const db = memoryDb();
    list(db, "full", { startsAt: ist("2026-12-30T19:00"), priceMin: 499, imageUrl: "https://img.example.test/a.jpg" });
    list(db, "bare", { startsAt: ist("2026-12-31T00:00"), timeKind: "date-only" });
    const html = await read(db, "/");
    const [full, bare] = html.split("<article").slice(1);
    expect(full).toContain('<span class="m-date">7:00 PM</span> · Hall madhapur');
    expect(full).toContain('<span class="m-price">₹499</span> · ');
    expect(full).toMatch(/<img src="https:\/\/img\.example\.test\/a\.jpg" alt="" decoding="async" referrerPolicy="no-referrer"\/>/);
    expect(bare).toContain('<p class="meta at">Hall madhapur</p>');
    expect(bare).not.toContain("m-price");
    expect(bare).not.toContain("<img");
    expect(bare).toContain("#comedy");
  });

  test("asks for four pictures at once, and for the rest as they come near", async () => {
    const db = memoryDb();
    for (const hour of [17, 18, 19, 20, 21, 22])
      list(db, `h${hour}`, { startsAt: ist(`2026-12-${hour > 18 ? 31 : 30}T${hour}:00`), imageUrl: "https://img.example.test/a.jpg" });
    const pictures = (await read(db, "/")).match(/<img [^>]*>/g)!;
    expect(pictures.map((img) => img.includes('loading="lazy"'))).toEqual([false, false, false, false, true, true]);
  });

  test("a list ordered by distance has no days, and its rows say theirs", async () => {
    const db = memoryDb();
    const venueId = resolveVenueId(db, { name: "Near Hall", area: "madhapur", latitude: 17.44, longitude: 78.39 });
    list(db, "near", { startsAt: ist("2026-12-31T19:00"), venueId });
    const html = await read(db, "/?lat=17.44&lng=78.39");
    expect(html).not.toContain("Tomorrow");
    expect(html).toContain("Thu 31 Dec · 7:00 PM");
  });
});

describe("what is on", () => {
  const seeded = () => {
    const db = memoryDb();
    list(db, "a", { startsAt: ist("2026-12-30T19:00"), isFree: true });
    list(db, "b", { startsAt: ist("2027-01-01T19:00"), priceMin: 300 });
    list(db, "c", { startsAt: ist("2027-01-02T19:00"), category: "music", area: "kondapur", isFree: true });
    list(db, "d", { startsAt: ist("2027-01-03T19:00"), title: "Telugu poetry", category: "community", priceMin: 900, source: "luma" });
    return db;
  };

  test("is written in words, each with a link that takes it off and leaves the rest", async () => {
    const db = seeded();
    const html = await read(db, "/?category=comedy&area=madhapur&free=true");
    expect(shown(html)).toEqual(["a"]);
    expect(html).toContain("Filters (3)");
    expect(html).toContain('<span class="meta">1 event</span>');
    expect(chips(html)).toEqual({
      Comedy: "/?area=madhapur&free=true",
      "In Madhapur": "/?category=comedy&free=true",
      Free: "/?category=comedy&area=madhapur",
    });
    expect(chips(await read(db, "/?language=telugu&max_price=1000&from=2027-01-01"))).toEqual({
      Telugu: "/?from=2027-01-01&max_price=1000",
      "From Fri, 1 Jan": "/?language=telugu&max_price=1000",
      "Under ₹1,000": "/?language=telugu&from=2027-01-01",
    });
    // The empty fields a plain form sends are no filter.
    const plain = await read(db, "/?category=&area=&from=&to=&max_price=");
    expect(chips(plain)).toEqual({});
    expect(plain).toContain("</svg>Filters</summary>");
  });

  test("old addresses give the events they gave, and a source stays until it is taken off", async () => {
    const db = seeded();
    for (const [path, ids] of [
      ["/", ["a", "b", "c", "d"]],
      ["/?source=luma", ["d"]],
      ["/?source=communitie&category=comedy", ["a", "b"]],
      ["/?category=music", ["c"]],
      ["/?area=kondapur", ["c"]],
      ["/?language=telugu", ["d"]],
      ["/?free=1", ["a", "c"]],
      ["/?max_price=300", ["a", "b", "c"]],
      ["/?from=2027-01-01&to=2027-01-02", ["b", "c"]],
    ] as const)
      expect({ path, ids: shown(await read(db, path)) }).toEqual({ path, ids: [...ids] });
    const html = await read(db, "/?source=luma");
    expect(chips(html)).toEqual({ "From Luma": "/" });
    expect(html).toContain('<input type="hidden" name="source" value="luma"/>');
    expect(html).toMatch(/<a class="link" href="\/">Clear filters<\/a>/);
  });

  test("a quick choice is shown as on, and the filters stay when another is chosen", async () => {
    const db = seeded();
    for (const [path, on] of [
      ["/", []],
      ["/today", ["Today"]],
      ["/tonight", ["Tonight"]],
      ["/this-weekend", ["This weekend"]],
      ["/?from=2027-01-01&to=2027-01-03", ["This weekend"]],
      ["/?from=2026-12-30&to=2027-01-05", ["Next 7 days"]],
      ["/free", ["Free"]],
    ] as const)
      expect({ path, on: current(await read(db, path)) }).toEqual({ path, on: [...on] });
    const html = await read(db, "/c/comedy");
    for (const href of ["/tonight?category=comedy", "/this-weekend?category=comedy", "/?category=comedy&amp;free=true"])
      expect(html).toContain(`href="${href}"`);
    // Dates that are a quick choice are not written a second time.
    expect(chips(await read(db, "/this-weekend?category=comedy"))).toEqual({ Comedy: "/this-weekend" });
  });

  test("an address keeps what the form has no field for", () => {
    const filters = readFilters(new URL("http://x/?organiser=o1&lat=17.4&lng=78.4&radius_km=5&sort=time&free=true&newcomer_friendly=1"));
    expect(listingHref(filters, NOW)).toBe("/?free=true&organiser=o1&newcomer_friendly=1&lat=17.4&lng=78.4&radius_km=5&sort=time");
  });

  test("a venue's page keeps its address", async () => {
    expect(chips(await read(seeded(), "/v/hall-madhapur?free=true&category=comedy"))).toEqual({
      Comedy: "/v/hall-madhapur?free=true",
      Free: "/v/hall-madhapur?category=comedy",
    });
  });
});

describe("the days the form asks for", () => {
  const seeded = () => {
    const db = memoryDb();
    list(db, "early", { startsAt: ist("2026-12-30T17:00") });
    list(db, "tonight", { startsAt: ist("2026-12-30T20:00"), category: "music" });
    list(db, "near", { startsAt: ist("2027-01-04T19:00") });
    list(db, "far", { startsAt: ist("2027-01-20T19:00"), area: "kondapur" });
    list(db, "last", { startsAt: ist("2027-01-26T23:00"), isFree: true });
    list(db, "past-it", { startsAt: ist("2027-01-27T00:30") });
    return db;
  };
  const form = (html: string) => /<form [^>]*action="([^"]*)"/.exec(html)?.[1];

  test("From alone runs as many days from there as the page does, in the list, its counts and the API", async () => {
    const db = seeded();
    const html = await read(db, "/?from=2027-01-20&to=");
    expect(shown(html)).toEqual(["far", "last"]);
    expect(html).toContain("Comedy (2)");
    const api = (await answer(db, "/api/events?from=2027-01-20").json()) as { events: { id: string }[] };
    expect(api.events.map(({ id }) => id)).toEqual(["far", "last"]);
    // A From gone by still means the week from now.
    expect(shown(await read(db, "/?from=2026-12-01"))).toEqual(["early", "tonight", "near"]);
  });

  test("a To before From is From's one day", async () => {
    const db = seeded();
    const html = await read(db, "/?from=2027-01-04&to=2026-12-30");
    expect(shown(html)).toEqual(["near"]);
    expect(Object.keys(chips(html))).toEqual(["Mon, 4 Jan"]);
    for (const path of ["/c/comedy", "/v/hall-madhapur"])
      expect([path, answer(db, `${path}?from=2027-01-04&to=2026-12-30`).status]).toEqual([path, 200]);
  });

  test("Tonight keeps the evening when a filter is applied, and gives way to days filled in", async () => {
    const db = seeded();
    const html = await read(db, "/tonight");
    expect(form(html)).toBe("/tonight");
    expect(html).toContain('name="from" value=""');
    const music = await read(db, "/tonight?category=music&from=&to=");
    expect([shown(music), current(music)]).toEqual([["tonight"], ["Tonight"]]);
    const days = await read(db, "/tonight?category=&from=2027-01-04&to=2027-01-20");
    expect(shown(days)).toEqual(["near", "far"]);
    expect(days).toContain("<h1>What’s on</h1>");
    expect([current(days), form(days)]).toEqual([[], "/"]);
  });

  test("a venue's form stays at the venue, counts its events, and has an answer when nothing matches", async () => {
    const db = seeded();
    const html = await read(db, "/v/hall-madhapur");
    expect(form(html)).toBe("/v/hall-madhapur");
    expect(html).toContain("Comedy (4)");
    expect(html).not.toContain("Kondapur (");
    expect(shown(await read(db, "/v/hall-madhapur?free=true"))).toEqual(["last"]);
    const none = answer(db, "/v/hall-madhapur?category=film&from=");
    expect(none.status).toBe(200);
    const text = await none.text();
    expect(text).toContain("No events match these filters.");
    expect(text).toContain('content="noindex"');
  });
});

test("a list holds only what is still to come, and the sitemap agrees", async () => {
  const db = memoryDb();
  list(db, "morning", { startsAt: ist("2027-01-03T09:00") });
  list(db, "undated", { startsAt: ist("2027-01-03T00:00"), timeKind: "date-only" });
  list(db, "evening", { startsAt: ist("2027-01-03T18:00"), area: "kondapur" });
  list(db, "late", { startsAt: ist("2027-01-03T22:00"), area: "kondapur" });
  const at = (local: string) => new Date(ist(`2027-01-03T${local}`));
  for (const path of ["/today", "/this-weekend", "/?from=2027-01-03&to=2027-01-09"])
    expect([path, shown(await read(db, path, at("21:00")))]).toEqual([path, ["undated", "late"]]);
  expect(shown(await read(db, "/tonight", at("21:00")))).toEqual(["late"]);
  expect(await read(db, "/today", at("21:00"))).toContain("Comedy (2)");
  const sitemap = await read(db, "/sitemap.xml", at("23:00"));
  expect(sitemap).toContain("/today<");
  expect(sitemap).not.toContain("/tonight<");
  expect(sitemap).not.toContain("/in/kondapur/this-weekend<");
});

test("a list that is cut says so, with or without a filter", async () => {
  const db = memoryDb();
  for (let i = 0; i < 201; i += 1)
    list(db, `n${i}`, {
      startsAt: new Date(Date.parse(ist("2026-12-31T09:00")) + i * 60_000).toISOString(),
      category: i ? "comedy" : "music",
    });
  const count = async (path: string) => /<span class="meta">([^<]*events?)<\/span>/.exec(await read(db, path))?.[1];
  expect(await count("/")).toBe("First 200 events");
  expect(await count("/?category=comedy")).toBe("First 200 events");
  expect(await count("/?category=music")).toBe("1 event");
  expect(await count("/?category=comedy&to=2026-12-30")).toBeUndefined();
});

describe("nothing on", () => {
  const NOINDEX = '<meta name="robots" content="noindex"/>';
  const wayOn = (html: string) =>
    /<div class="nothing"><p>([^<]*)<\/p>(?:<a class="button secondary" href="([^"]*)">([^<]*)<\/a>)?/.exec(html)?.slice(1);

  test("a quick choice says so, stays out of search results and offers the next list that has something", async () => {
    const db = memoryDb();
    list(db, "sat", { startsAt: ist("2027-01-02T19:00"), priceMin: 300 });
    for (const [path, words] of [
      ["/today", "Nothing is listed for today."],
      ["/tonight", "Nothing is listed for tonight."],
      ["/free", "Nothing free is listed for the next seven days."],
    ]) {
      const response = answer(db, path!);
      expect(response.status).toBe(200);
      const html = await response.text();
      expect(html).toContain(NOINDEX);
      expect(wayOn(html)).toEqual([words, "/this-weekend", "See this weekend"] as string[]);
    }
    // Sunday 3 January: the weekend has nothing left, and Tuesday has.
    list(db, "tue", { startsAt: ist("2027-01-05T19:00") });
    const sunday = new Date(ist("2027-01-03T12:00"));
    expect(wayOn(await read(db, "/this-weekend", sunday))).toEqual([
      "Nothing is listed for this weekend.",
      "/?from=2027-01-03&amp;to=2027-01-09",
      "See the next 7 days",
    ]);
    expect(await read(db, "/this-weekend")).not.toContain(NOINDEX);
    // Sunday evening with only a morning event: the weekend's list has nothing either, so no page leads to it.
    const morning = memoryDb();
    list(morning, "over", { startsAt: ist("2027-01-03T10:00"), isFree: true });
    for (const path of ["/", "/today", "/tonight", "/free"])
      expect([path, wayOn(await read(morning, path, new Date(ist("2027-01-03T20:00"))))?.[1]]).toEqual([path, undefined]);
    // With nothing anywhere there is no way on to offer.
    expect(wayOn(await read(memoryDb(), "/tonight"))).toEqual(["Nothing is listed for tonight.", undefined, undefined] as never);
    expect(await read(memoryDb(), "/")).not.toContain(NOINDEX);
  });

  test("filters that match nothing can be cleared, and the days stay", async () => {
    const db = memoryDb();
    list(db, "tonight", { startsAt: ist("2026-12-30T19:00") });
    expect(wayOn(await read(db, "/?category=film"))).toEqual(["No events match these filters.", "/", "Clear filters"]);
    expect(wayOn(await read(db, "/tonight?category=film"))).toEqual(["No events match these filters.", "/tonight", "Clear filters"]);
    expect(wayOn(await read(db, "/?organiser=nobody"))?.[2]).toBe("Clear filters");
  });

  test("an area, a kind or a venue with nothing on is not there", () => {
    const db = memoryDb();
    list(db, "tonight", { startsAt: ist("2026-12-30T19:00") });
    for (const path of ["/in/kompally", "/c/film", "/c/film/this-weekend", "/in/madhapur/c/film", "/v/none"])
      expect([path, answer(db, path).status]).toEqual([path, 404]);
  });
});

test("the headings and the lines under them are plain words, and true of the list", async () => {
  const db = memoryDb();
  list(db, "a", { startsAt: ist("2027-01-01T19:00") });
  list(db, "b", { startsAt: ist("2027-01-01T19:00"), area: "other", category: "other" });
  const top = async (path: string) => /<h1>([^<]*)<\/h1>(?:<p class="lede">([^<]*))?/.exec(await read(db, path))?.slice(1);
  expect(await top("/")).toEqual(["What’s on", "Hyderabad events for the next seven days."]);
  expect(await top("/?from=2027-01-01&to=2027-02-01")).toEqual(["What’s on", "Hyderabad events on the days you chose."]);
  expect(await top("/c/comedy")).toEqual(["Comedy in Hyderabad", "In the next seven days."]);
  expect((await top("/?from=2027-01-04"))?.[1]).toBe("Hyderabad events for seven days from Monday 4 January.");
  expect((await top("/?from=2026-12-01"))?.[1]).toBe("Hyderabad events for the next seven days.");
  expect((await top("/c/comedy?from=2027-01-01"))?.[1]).toBe("Events for seven days from Friday 1 January.");
  expect((await top("/v/hall-madhapur?from=2027-01-01"))?.[1]).toBe("Events for 30 days from Friday 1 January.");
  expect((await top("/v/hall-madhapur?to=2027-01-01"))?.[1]).toBe("Events on the days you chose.");
  expect(await top("/c/other")).toEqual(["Other events in Hyderabad", "In the next seven days."]);
  expect((await top("/in/other"))?.[0]).toBe("Events elsewhere in Hyderabad");
  expect((await top("/in/madhapur/c/comedy"))?.[0]).toBe("Comedy in Madhapur");
  expect((await top("/this-weekend"))?.[1]).toBe("Friday to Sunday, across the city.");
  expect((await top("/this-weekend?area=madhapur"))?.[1]).toBe("Friday to Sunday.");
  expect((await top("/tonight"))?.[1]).toBe("From 5 pm tonight.");
});

test("the picks stand on the front page while nothing is chosen, and only with something left in them", async () => {
  const db = memoryDb();
  list(db, "a", { startsAt: ist("2027-01-01T19:00") });
  const at = NOW.toISOString();
  const days = { firstDay: "2027-01-01", lastDay: "2027-01-03" };
  const id = createEdition(db, { slug: "first", kind: "weekly", title: null, ...days }, at)!; // a new slug always gets an id
  saveEdition(db, id, { title: null, intro: null, ...days, items: [{ eventId: "a", line: "A quiet one." }] }, at);
  setEditionState(db, id, "published", at);
  const has = async (path: string, now = NOW) => (await read(db, path, now)).includes('href="/picks/first"');
  expect(await has("/")).toBe(true);
  expect(await has("/?utm_source=chat")).toBe(true);
  for (const path of ["/?category=comedy", "/?from=2027-01-01&to=2027-01-03", "/this-weekend", "/c/comedy"])
    expect([path, await has(path)]).toEqual([path, false]);
  expect(await has("/", new Date(ist("2027-01-01T20:00")))).toBe(false);
});
