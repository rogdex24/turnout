import { expect, test } from "bun:test";
import type { Occurrence } from "../src/catalog/types.js";
import { fetchAllEvents, parseFeed, toOccurrence } from "../src/ingestion/sources/lamakaan.js";
import type { FetchedItem } from "../src/ingestion/sources/types.js";
import { runSync } from "../src/ingestion/sync.js";
import feed from "./fixtures/lamakaan-events.json";
import { memoryDb } from "./helpers.js";

// An invented programme in the feed's shape. The real one names private people, so it stays out of the repo.
const NOW = new Date("2026-12-29T06:00:00.000Z");
const first = feed.events[0]!; // the fixture has eight
const withFirst = (change: object) => ({ ...feed, events: [{ ...first, ...change }, ...feed.events.slice(1)] });
const answer = (body: unknown, init?: ResponseInit) => async () => new Response(JSON.stringify(body), init);
const items = (payload: unknown = feed): FetchedItem[] =>
  parseFeed(payload).map((raw) => ({ id: raw.id, raw, occurrences: [toOccurrence(raw, NOW)!] })); // every event is in the window

test("one request asks for today and the 89 days after it, by the day in India", async () => {
  const urls: string[] = [];
  const fetchImpl = async (url: string | URL | Request) => {
    urls.push(String(url));
    return Response.json(feed);
  };
  // 1 AM on 30 December in Hyderabad.
  expect(await fetchAllEvents({ fetchImpl, now: () => new Date("2026-12-29T19:30:00.000Z") })).toHaveLength(8);
  expect(urls).toEqual(["https://lamakaan.com/events.json?start=2026-12-30&end=2027-03-29"]);
});

test("an answer that is not the programme throws, so a sync never delists on it", async () => {
  await expect(fetchAllEvents({ fetchImpl: answer(feed, { status: 503 }) })).rejects.toThrow("503");
  await expect(fetchAllEvents({ fetchImpl: async () => new Response("<html>") })).rejects.toThrow();
  for (const body of [null, [], {}, { ...feed, events: undefined }, { ...feed, events: {} }, { ...feed, venue: undefined }]) {
    expect(() => parseFeed(body)).toThrow("no venue or no event list");
  }
  expect(parseFeed({ ...feed, events: [] })).toEqual([]);
});

test("a malformed event costs only itself, and a feed of mostly malformed ones throws", () => {
  for (const change of [{ id: null }, { title: " " }, { url: "/event" }, { start: "soon" }, { start: "2026-12-30T18:00:00" }]) {
    expect(parseFeed(withFirst(change)).map((event) => event.id)).toEqual(feed.events.slice(1).map((event) => String(event.id)));
  }
  expect(parseFeed({ ...feed, events: [...feed.events.slice(0, 4), null, 1, {}, []] })).toHaveLength(4);
  expect(() => parseFeed({ ...feed, events: [...feed.events.slice(0, 3), null, 1, {}, []] })).toThrow("4 of 7");
});

test("an event becomes one occurrence at Lamakaan, keyed by its day in India, with no price and no claim that it is free", () => {
  const occurrence = toOccurrence(parseFeed(feed)[0]!, NOW)!;
  expect(occurrence).toMatchObject({
    sourceEventId: "9001",
    sourceSlotId: "2026-12-30",
    title: "Winter Classics: The Paper Boat",
    startsAt: "2026-12-30T12:30:00.000Z",
    endsAt: "2026-12-30T16:30:00.000Z",
    venueName: "Lamakaan",
    latitude: 17.421064,
    longitude: 78.447424,
    priceMin: null,
    isFree: false,
    imageUrl: first.image,
  });
  expect(occurrence.description).toHaveLength(400);
  // Half past midnight in Hyderabad is still the day before in UTC.
  expect(toOccurrence(parseFeed(feed)[6]!, NOW)).toMatchObject({ sourceSlotId: "2027-01-17", startsAt: "2027-01-16T19:00:00.000Z" });
});

test("an end that is missing, unreadable or not after the start is no end, and only an https cover is kept", () => {
  for (const end of [null, "late", first.start, "2026-12-30T17:00:00+05:30"]) expect(parseFeed(withFirst({ end }))[0]!.endsAt).toBeNull();
  for (const image of [null, "http://admin.lamakaan.com/a", "/a"]) expect(parseFeed(withFirst({ image }))[0]!.imageUrl).toBeNull();
});

test("a sync gives each event the right kind, no tag from its label, and a host only when Lamakaan is the host", async () => {
  const db = memoryDb();
  await runSync({ db, now: () => NOW, fetchedBySource: { lamakaan: items() } });
  const rows = db
    .query(
      `SELECT l.src_event_id, e.category, e.area, o.name, (SELECT group_concat(tag_id) FROM event_tag WHERE event_id = e.id)
       FROM listing l JOIN event e ON e.id = l.event_id LEFT JOIN organiser o ON o.id = e.organiser_id ORDER BY 1`,
    )
    .values();
  expect(rows).toEqual([
    ["9001", "film", "banjara-hills", "Lamakaan", null],
    ["9002", "community", "banjara-hills", null, null],
    ["9003", "theatre", "banjara-hills", null, null],
    ["9004", "community", "banjara-hills", null, null],
    ["9005", "other", "banjara-hills", null, null],
    ["9006", "theatre", "banjara-hills", null, null],
    ["9007", "workshop", "banjara-hills", null, "activity:painting"],
    ["9008", "community", "banjara-hills", null, null],
  ]);
  expect(db.query("SELECT DISTINCT price_min, is_free FROM event").values()).toEqual([[null, 0]]);
  // Nor does a private name stay in the archive of what was fetched.
  expect(db.query("SELECT count(*) AS n FROM raw_payload WHERE body LIKE '%Example Host%'").get()).toEqual({ n: 0 });
  expect(db.query("SELECT src_description AS text FROM listing WHERE src_event_id = '9001'").get()).toMatchObject({
    text: expect.stringContaining("a boat & a river"),
  });
  db.close();
});

test("another site's copy joins the event, which takes the venue's own words and keeps the price and the picture only the copy has", async () => {
  for (const venueName of ["Lamakaan", "Lamakaan, Banjara Hills"]) {
    for (const source of ["allevents", "meraevents"]) {
      const db = memoryDb();
      const own = items().filter((item) => item.id === "9003");
      const copy: Occurrence = {
        ...own[0]!.occurrences[0]!,
        timeKind: "timed",
        sourceEventId: "copy",
        title: "The Last Roti | Hyderabad",
        startsAt: "2027-01-03T14:00:00.000Z",
        endsAt: null,
        venueName,
        latitude: 17.4211,
        longitude: 78.4475,
        priceMin: 100,
        imageUrl: "https://example.com/roti",
        sourceUrl: "https://example.com/copy",
      };
      const others = { [source]: [{ id: "copy", raw: {}, occurrences: [copy] }] };
      const read = () => db.query("SELECT id, title, starts_at, booking_url, price_min, image_url, updated_at FROM event").all();
      await runSync({ db, now: () => NOW, fetchedBySource: others });
      const [before] = read() as { id: string }[];

      await runSync({ db, now: () => NOW, fetchedBySource: { ...others, lamakaan: own } });
      const merged = read();
      expect(merged).toMatchObject([
        {
          id: before!.id,
          title: "The Last Roti",
          starts_at: "2027-01-03T14:30:00.000Z",
          booking_url: "https://lamakaan.com/index.php/event-page/?event_id=9003",
          price_min: 100,
          image_url: "https://example.com/roti",
        },
      ]);
      expect(db.query("SELECT v.name FROM event e JOIN venue v ON v.id = e.venue_id").values()).toEqual([["Lamakaan"]]);
      // The same again changes nothing.
      await runSync({ db, now: () => new Date(NOW.getTime() + 3_600_000), fetchedBySource: { ...others, lamakaan: own } });
      expect(read()).toEqual(merged);
      db.close();
    }
  }
});

test("an event that moves to another day keeps its event", async () => {
  const db = memoryDb();
  const sync = (payload: unknown) => runSync({ db, now: () => NOW, fetchedBySource: { lamakaan: items(payload).slice(0, 1) } });
  const read = () => db.query("SELECT id, starts_at FROM event").all() as { id: string }[];
  await sync(feed);
  const [before] = read();
  await sync(withFirst({ start: "2027-01-06T18:00:00+05:30", end: "2027-01-06T22:00:00+05:30" }));
  expect(read() as unknown[]).toEqual([{ id: before!.id, starts_at: "2027-01-06T12:30:00.000Z" }]);
  db.close();
});
