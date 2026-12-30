import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import type { Occurrence } from "../src/catalog/types.js";
import {
  type AllEventsRawEvent,
  dropVenueFloodedTitles,
  parseListingPage,
  parsePrice,
  parseStartsAt,
  toOccurrence,
} from "../src/ingestion/sources/allEvents.js";
import { runSync } from "../src/ingestion/sync.js";
import { indianMobile } from "./appHelpers.js";
import { memoryDb } from "./helpers.js";

const fixture = fs.readFileSync(path.join(import.meta.dir, "fixtures", "allevents-hyderabad-page1.html"), "utf8");

test("parses a real Hyderabad listing page into raw events", () => {
  const events = parseListingPage(fixture);
  expect(events.length).toBe(45);

  const surotsav = events.find((event) => event.title === "Federal Bank Bharat Surotsav")!;
  expect(surotsav.venueName).toBe("Shilpakala Vedika: Hyderabad");
  expect(surotsav.latitude).toBeCloseTo(17.451401, 4);
  expect(surotsav.startsAtText).toBe("Sat, 19 Sep • 06:00 PM");
});

test("reads the host of each event from the page's event list, and leaves out accounts that only list other people's events", () => {
  const byTitle = new Map(parseListingPage(fixture).map((event) => [event.title, event.organiserName]));
  expect(byTitle.get("Developer Event and Conference Hyderabad- ET DevNext")).toBe("Economictimes Times"); // two spaces on the page
  expect(byTitle.get("START UP STRUGGLES")).toBe("SAKTHI THE GROWING POWER LLP"); // a trailing space on the page
  expect(byTitle.get("PAPEXPO 2026")).toBe("PapExpo");
  // Listed by Event Navigator, Momentum and RunnersDuniya.com.
  expect(byTitle.get("Standing Up by Kunal Kamra")).toBeNull();
  expect(byTitle.get("Seedhe Maut")).toBeNull();
  expect(byTitle.get("Grace Cancer Run Hyderabad 2026")).toBeNull();
  expect([...byTitle.values()].filter((name) => name !== null)).toHaveLength(12);

  const papExpo = parseListingPage(fixture).find((event) => event.title === "PAPEXPO 2026")!;
  expect(toOccurrence(papExpo, new Date("2026-09-08T12:00:00Z"))?.organiser).toBe("PapExpo");
});

test("a page whose event list is missing or broken still gives its events, without hosts", () => {
  for (const html of [
    fixture.replace("_this.events_data = [{", "_this.other = [{"),
    fixture.replace("_this.events_data = [{", "_this.events_data = [{,"),
  ]) {
    const events = parseListingPage(html);
    expect(events.length).toBe(45);
    expect(events.every((event) => event.organiserName === null)).toBe(true);
  }
});

test("every parsed card resolves to a usable occurrence or is deliberately held", () => {
  const events = parseListingPage(fixture);
  const held = events.filter((event) => toOccurrence(event, new Date("2026-09-08T12:00:00Z")) === null);
  expect(held.length).toBe(0);
});

test("parses a bulleted date with no year, rolling to next year only when the date would be in the past", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  expect(parseStartsAt("Sat, 19 Sep • 06:00 PM", now)).toBe("2026-09-19T12:30:00.000Z");
});

test("parses a dashed date that already carries its own year", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  expect(parseStartsAt("Fri, 02 Oct, 2026 - 06:30 PM", now)).toBe("2026-10-02T13:00:00.000Z");
});

test("rolls a year-less date into next year once it would otherwise be in the past", () => {
  const now = new Date("2026-12-30T12:00:00Z");
  expect(parseStartsAt("Fri, 02 Jan • 06:30 PM", now)).toBe("2027-01-02T13:00:00.000Z");
});

test("parses price text, keeping 'unknown' distinct from 'free'", () => {
  expect(parsePrice("Free")).toEqual({ priceMin: 0, isFree: true });
  expect(parsePrice("INR 499")).toEqual({ priceMin: 499, isFree: false });
  expect(parsePrice("INR 1.0k")).toEqual({ priceMin: 1000, isFree: false });
  expect(parsePrice(null)).toEqual({ priceMin: null, isFree: false });
});

function rawEvent(overrides: Partial<AllEventsRawEvent> = {}): AllEventsRawEvent {
  return {
    id: "1",
    title: "Test Event",
    sourceUrl: "https://allevents.in/hyderabad/test/1",
    venueName: "Lamakaan",
    address: "Banjara Hills, Hyderabad",
    latitude: 17.4,
    longitude: 78.4,
    startsAtText: "Sat, 19 Sep • 06:00 PM",
    priceText: "Free",
    organiserName: null,
    ...overrides,
  };
}

test("holds an event with no venue and no address as online-only", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  expect(toOccurrence(rawEvent({ venueName: null, address: null }), now)).toBeNull();
});

test("holds an event whose title matches a known spam pattern", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  expect(toOccurrence(rawEvent({ title: "Free Astrology Reading" }), now)).toBeNull();
});

test("holds an event more than 400 days out", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  expect(toOccurrence(rawEvent({ startsAtText: "Fri, 02 Oct, 2028 - 06:30 PM" }), now)).toBeNull();
});

test("drops every listing for a title flooding more than 12 distinct venues", () => {
  const flooded = Array.from({ length: 13 }, (_, i) => rawEvent({ id: `${i}`, title: "Free Movie Night", venueName: `Venue ${i}` }));
  const clean = [rawEvent({ id: "clean", title: "Open Mic" })];
  const survivors = dropVenueFloodedTitles([...flooded, ...clean]);
  expect(survivors).toEqual(clean);
});

test("allEvents rejects non-http source URLs at normalization", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  for (const sourceUrl of [
    "javascript:alert(1)",
    "data:text/html,hi",
    "//example.test/event",
    "/event",
    "https://",
    "http:/example.test/event",
  ]) {
    expect(toOccurrence(rawEvent({ sourceUrl }), now)).toEqual(null);
  }
  expect(toOccurrence(rawEvent({ sourceUrl: "http://example.test/event" }), now)).not.toEqual(null);
});

const NOW = new Date("2026-09-08T12:00:00Z");
const isHeld = (overrides: Partial<AllEventsRawEvent>) => toOccurrence(rawEvent(overrides), NOW) === null;

test("holds advertisements and empty titles, and keeps short, odd and other-language ones", () => {
  for (const title of [
    "Join the Best MEP Training Institute in Hyderabad India",
    "CALL ME FOR A SITE VISIT",
    "SELL YOUR CAR SCRAP TODAY!",
    "Official Presentation of Sample College",
    "Master of Technology(MTech):Preview, EntranceTest &amp; Interview",
    "Scholarship Test 2026",
    "A cup of warmth \u2615 Streaming Jan 22 on SOME TV.",
    "MBA Admissions Open",
    "Cctv",
    "V",
    "ab!",
    indianMobile(),
    `Mob: ${indianMobile()} / ${indianMobile()}`,
    `${indianMobile()}!!!`,
    `Jo ${indianMobile()}`,
    "\u{1F697}\u{1F4B0}",
  ]) {
    expect({ title, held: isHeld({ title }) }).toEqual({ title, held: true });
  }
  for (const title of [
    "Kirtan",
    "Jam",
    "\u0C2E\u0C3E", // two code points of Telugu, one word
    "\u0BAA\u0BCA\u0B99\u0BCD\u0B95\u0BB2\u0BCD \u0BB5\u0BBF\u0BB4\u0BBE", // Pongal Vizha
    "holi",
    "islamic studies",
    "Zumba Instructor Training",
    "Be Your Best: Strength Training Workshop",
    "College Fest 2026",
    "Campus Visit and Concert",
    "Join us for a site visit to the Qutb Shahi Tombs",
    "Free Admission Open Mic Night",
    "Poetry Night, Admission Open to All",
    "Live Streaming Setup Workshop",
    "INDUSTRIAL RO PLANTS TRAINING",
  ]) {
    expect({ title, held: isHeld({ title }) }).toEqual({ title, held: false });
  }
});

test("holds a listing whose own words put it in another state or country, never one near the city", () => {
  const outside = { latitude: 17.1355, longitude: 78.2786 };
  // AllEvents makes up a point in our city for Hyderabad in Pakistan.
  expect(isHeld({ venueName: "Main National Highway, Qasimabad, Hyderabad, Sindh, Pakistan" })).toBe(true);
  expect(isHeld({ venueName: "Tiruvannamalai", address: "Kothur 509228, India", ...outside })).toBe(true);
  expect(isHeld({ venueName: "Beach Resort", address: "Gokarna, Karnataka 581326, India", ...outside })).toBe(true);
  expect(isHeld({ venueName: "Gokarna, Karnataka, India", address: null, latitude: null, longitude: null })).toBe(true);
  expect(isHeld({ venueName: "Beach Resort", address: "Main Road, Vijayawada 520001, India", ...outside })).toBe(true);

  expect(isHeld({ venueName: "Sindhu Hospital, HITEC City, Hyderabad" })).toBe(false);
  expect(isHeld({ venueName: "Future City", address: "Mucherla, Telangana 509358, India", ...outside })).toBe(false);
  expect(isHeld({ venueName: "Farm Resort", address: "Kothur 509228, India", ...outside })).toBe(false);
  expect(isHeld({ venueName: "Fort Warangal", address: "Warangal 506002, India", latitude: 17.95, longitude: 79.6 })).toBe(false);
  expect(isHeld({ venueName: "Farm Resort", address: "Old Highway", ...outside })).toBe(false);
  // Addresses from before Telangana was a state: our PIN code decides, not the old state's name.
  const noPoint = { latitude: null, longitude: null };
  expect(isHeld({ venueName: "Cafe", address: "Kondapur, Andhra Pradesh 500084, India", ...noPoint })).toBe(false);
  expect(isHeld({ venueName: "Cafe", address: "Kothur, Andhra Pradesh 509228, India", ...outside })).toBe(false);
  expect(isHeld({ venueName: "Gokarna, Karnataka, India", address: "Kothur 509228, India", ...outside })).toBe(true);
  expect(isHeld({ venueName: "Cafe", address: "Vijayawada, Andhra Pradesh 520001, India", ...noPoint })).toBe(true);
  // A point here wins over an old address.
  expect(isHeld({ address: "Banjara Hills, Andhra Pradesh, India" })).toBe(false);
});

test("midnight is AllEvents' way to say no time was given, so only the day is kept", () => {
  // The page's own example: a book lovers' meet-up at "12:00 AM".
  const meetUp = parseListingPage(fixture).find((event) => event.startsAtText === "Tue, 08 Sep, 2026 - 12:00 AM")!;
  expect(toOccurrence(meetUp, NOW)).toMatchObject({ timeKind: "date-only", startsAt: "2026-09-07T18:30:00.000Z", endsAt: null });
  for (const time of ["12:30 AM", "11:59 PM", "12:00 PM"]) {
    expect(toOccurrence(rawEvent({ startsAtText: `Sat, 19 Sep \u2022 ${time}` }), NOW)?.timeKind).toBe("timed");
  }
});

test("the next sync gives a stored event its better kind and takes its false midnight away, on the same event", async () => {
  const db = memoryDb();
  const raw = rawEvent({ title: "Going Nowhere", venueName: "The Comedy Theatre", startsAtText: "Sat, 19 Sep \u2022 12:00 AM" });
  const occurrence = toOccurrence(raw, NOW)!;
  const read = () => db.query("SELECT id, category, starts_at, time_kind FROM event").all() as { id: string }[];
  const sync = (occurrences: (typeof occurrence)[]) =>
    runSync({ db, now: () => NOW, fetchedBySource: { allevents: [{ id: raw.id, raw, occurrences }] } });

  await sync([{ ...occurrence, timeKind: "timed", endsAt: null }]);
  db.exec("UPDATE listing SET category = 'other'; UPDATE event SET category = 'other'");
  const [before] = read();
  await sync([occurrence]);
  expect(read() as unknown[]).toEqual([
    { id: before!.id, category: "comedy", starts_at: "2026-09-18T18:30:00.000Z", time_kind: "date-only" },
  ]);
});

test("a midnight start on another source and AllEvents' copy of it stay one event", async () => {
  const db = memoryDb();
  const raw = rawEvent({ title: "Construction Exhibition Hyderabad", venueName: "HITEX", startsAtText: "Sat, 19 Sep \u2022 12:00 AM" });
  const copy = toOccurrence(raw, NOW)!;
  const fair = { ...copy, sourceEventId: "fair", timeKind: "timed" as const, endsAt: "2026-09-20T18:30:00.000Z" };
  const sync = (allevents: Occurrence) =>
    runSync({
      db,
      now: () => NOW,
      fetchedBySource: {
        meraevents: [{ id: "fair", raw: {}, occurrences: [fair] }],
        allevents: [{ id: raw.id, raw, occurrences: [allevents] }],
      },
    });
  const read = () => db.query("SELECT e.id, count(*) AS listings FROM event e JOIN listing l ON l.event_id = e.id GROUP BY e.id").all();

  await sync({ ...copy, timeKind: "timed", endsAt: null }); // as it was stored before
  const before = read();
  expect(before).toMatchObject([{ listings: 2 }]);
  await sync(copy);
  expect(read()).toEqual(before);
});
