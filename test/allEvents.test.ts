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
import { setEventSaved } from "../src/social/activity.js";
import { queueEventChanges } from "../src/social/eventChanges.js";
import { indianMobile } from "./appHelpers.js";
import { seedMember } from "./helpers/socialFixture.js";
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

test("a page whose event list is missing or broken still gives its events, without hosts, ends or labels", () => {
  for (const html of [
    fixture.replace("_this.events_data = [{", "_this.other = [{"),
    fixture.replace("_this.events_data = [{", "_this.events_data = [{,"),
  ]) {
    const events = parseListingPage(html);
    expect(events.length).toBe(45);
    for (const event of events) expect(event).toMatchObject({ organiserName: null, localStart: null, localEnd: null, labels: [] });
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
    imageUrl: null,
    organiserName: null,
    localStart: null,
    localEnd: null,
    labels: [],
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
    "##This Sankranti, let your home shine brihter#",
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

/** The page's own list, as the parser reads it. */
const listed = JSON.parse(fixture.match(/_this\.events_data = (\[\{.*\}\]);/)![1]!) as Record<string, unknown>[];
const withList = (change: (item: Record<string, unknown>) => unknown) =>
  fixture.replace(/_this\.events_data = \[\{.*\}\];/, () => `_this.events_data = ${JSON.stringify(listed.map(change))};`);
/** "Sat Sep 19 2026 at 06:00 pm", as the list shows an epoch that is the clock in India written as UTC. */
const shown = (seconds: number) => {
  const at = new Date(seconds * 1000).toISOString();
  const hour = Number(at.slice(11, 13));
  const day = new Date(seconds * 1000).toUTCString().replace(/^(\w+), (\d+) (\w+) (\d+).*/, "$1 $3 $2 $4");
  return `${day} at ${String(hour % 12 || 12).padStart(2, "0")}:${at.slice(14, 16)} ${hour < 12 ? "am" : "pm"}`;
};

test("every epoch of the page's list is the clock in India written as UTC, by the list's own words", () => {
  expect(listed).toHaveLength(45);
  for (const item of listed) {
    // One record shows the day without its time.
    expect(shown(Number(item.start_time))).toStartWith(item.start_time_display as string);
    expect(shown(Number(item.end_time))).toStartWith(item.end_time_display as string);
  }
});

test("every event gets the start of its own card, a featured one too", () => {
  const starts = new Map(listed.map((item) => [String(item.event_id), Number(item.start_time)]));
  const events = parseListingPage(fixture);
  expect(events).toHaveLength(45);
  for (const event of events) {
    // The list is the clock in India written as UTC.
    const start = new Date((starts.get(event.id)! - 5.5 * 3600) * 1000).toISOString();
    expect([event.title, parseStartsAt(event.startsAtText!, NOW)]).toEqual([event.title, start]);
  }
});

test("the end and the kind of every event of the page", async () => {
  const db = memoryDb();
  const items = parseListingPage(fixture).map((raw) => ({ id: raw.id, raw, occurrences: [toOccurrence(raw, NOW)!] }));
  await runSync({ db, now: () => NOW, fetchedBySource: { allevents: items } });
  const rows = db
    .query(`SELECT src_title AS title, strftime('%m-%d %H:%M', src_ends_at, '+330 minutes') AS ends, category FROM listing ORDER BY rowid`)
    .all() as { title: string; ends: string | null; category: string }[];
  expect(rows.map((row) => [row.title.slice(0, 40), row.ends, row.category])).toEqual([
    ["Federal Bank Bharat Surotsav", null, "music"],
    ["SPB Lives on SP Charan Live", null, "music"],
    ["Jewellery World Exhibition Hyderabad (Fr", "09-20 20:00", "community"],
    ["Allow Me!: A Standup Comedy Show by Rahu", "10-03 21:00", "comedy"],
    ["Taylor Swift: The Night Of A Showgirl (F", null, "nightlife"],
    ["Design Democracy 2026", null, "community"],
    ["UK & Germany Education Fair – Plan with ", "09-12 16:00", "community"],
    ["Brew Beats: Hyderabad's Ultimate Brews a", "09-12 21:00", "music"],
    ["Federal Bank Gunners Soldierathon Hydera", null, "sports"],
    ["Jewellery World Exhibition Hyderabad", null, "community"],
    ["Daniel Fernandes - Do You Know Who I Am?", null, "comedy"],
    ["Dhanunjay seepana", null, "music"],
    ["Developer Event and Conference Hyderabad", null, "community"],
    ["RUHBARU - Orchestral Qawwali Project", "09-20 21:30", "music"],
    ["Godawan Durbar Evenings - Orchestral Qaw", "09-20 21:30", "music"],
    ["Cardiac Rehab Run", null, "sports"],
    ["JEWELLERY WORLD EXHIBITIONS HYDERABAD SE", "09-20 20:00", "community"],
    ["The Other Side - . Cera Khin", "09-13 00:30", "music"],
    ["Co-Founder Circle – 2nd Edition", "09-12 13:00", "community"],
    ["Grand Food Fest 2026 – South India's Gre", null, "food"],
    ["Corporate Majdoor By Anmol Garg", null, "comedy"],
    ["Abijit Ganguly Live", null, "comedy"],
    ["Cry Daddy by Anirban Dasgupta", null, "comedy"],
    ["SALT AIR & SWIFTS FLAIR", null, "music"],
    ["Bhajan Mahotsav", "10-02 21:30", "music"],
    ["Seedhe Maut", "10-04 00:30", "music"],
    ["Fake Wedding", null, "nightlife"],
    ["Insecure by Gokul Kumar", null, "comedy"],
    ["Grace Cancer Run Hyderabad 2026", null, "sports"],
    ["A Night for Arijit singh . Root Three Fi", null, "music"],
    ["Office chugli stand-up comedy crowd work", null, "comedy"],
    ["OG TOUR INDIA WITH THAMAN - LIVE IN HYDE", null, "music"],
    ["Standing Up by Kunal Kamra", "10-11 16:30", "other"],
    ["Over Confidence - Ravi Khurana LIVE", null, "comedy"],
    ["Halki Halki Fati? By Vikas Kush Sharma", null, "comedy"],
    ["START UP STRUGGLES", null, "community"],
    ["The Book Lovers’ Meet-Up — Read, Reflect", null, "community"],
    ["Sapan Verma Live - 2026 New Tour", null, "comedy"],
    ["Techcanvass Connect Summit Hyderabad", "09-19 14:15", "community"],
    ["PAPEXPO 2026", "10-03 18:00", "community"],
    ["THE ROOM OF MEMORIES", "10-10 12:15", "theatre"],
    ["Dandiya Nights 2026 - Hyderabad", "10-11 23:00", "community"],
    ["Abijit Ganguly Live!", null, "comedy"],
    ["Lets Talk About It", "10-04 21:30", "community"],
    ["Seed Business School Festival 2026 - Hyd", "10-15 21:30", "community"],
  ]);
  // What we list apart as a trade fair goes by the title alone, so no label adds or hides one.
  const trade = db.query("SELECT e.title FROM event_tag t JOIN event e ON e.id = t.event_id WHERE t.tag_id = 'audience:trade'");
  // Three listings of the jewellery fair are one event, under the title of any of them.
  const firstWords = trade.values().map(([title]) => String(title).toLowerCase().split(" ")[0]);
  expect(firstWords.sort()).toEqual(["jewellery", "papexpo", "uk"]);
});

test("an end counts only when it can be the end of this occasion", () => {
  const local = (text: string) => Date.parse(`${text}:00Z`) / 1000;
  const end = (localEnd: string | null, overrides: Partial<AllEventsRawEvent> = {}, start = "2026-09-19T18:00") =>
    toOccurrence(rawEvent({ localStart: local(start), localEnd: localEnd === null ? null : local(localEnd), ...overrides }), NOW)!.endsAt;
  const fair = { startsAtText: "Sat, 19 Sep \u2022 10:00 AM" };
  const opens = "2026-09-19T10:00";

  expect(end("2026-09-19T21:00")).toBe("2026-09-19T15:30:00.000Z");
  expect(end("2026-09-20T05:00")).toBe("2026-09-19T23:30:00.000Z"); // a party until the morning
  expect(end("2026-09-20T01:00", fair, opens)).toBe("2026-09-19T19:30:00.000Z"); // a festival from morning to night
  expect(end("2026-09-21T20:00", fair, opens)).toBe("2026-09-21T14:30:00.000Z"); // a fair of three days
  for (const [localEnd, overrides, start] of [
    [null],
    ["2026-09-19T18:00"], // no end given
    ["2026-09-19T17:00"], // before the start
    ["2026-09-19T19:00"], // the hour nobody chose
    ["2026-09-19T23:59"], // a day, not a time
    ["2026-09-20T21:00"], // two evenings
    ["2026-09-26T18:00"], // the last show of a run
    ["2026-09-26T21:00"],
    ["2026-09-19T21:00", { startsAtText: "Sat, 19 Sep \u2022 06:00 PM + 2 more" }],
    ["2026-09-19T21:00", {}, "2026-09-19T17:00"], // the list means another start than the card
    ["2026-09-19T21:00", {}, "2026-09-19T12:30"], // as if the epochs were real ones
    ["2026-09-20T10:00", fair, opens], // the second morning of a workshop
    ["2026-09-20T09:00", fair, opens],
    ["2026-09-20T17:00", { startsAtText: "Sat, 19 Sep \u2022 03:00 PM" }, "2026-09-19T15:00"], // a matinee on two days
    ["2026-09-21T18:00", { startsAtText: "Sat, 19 Sep \u2022 04:00 PM" }, "2026-09-19T16:00"],
    ["2026-09-26T10:00", fair, opens],
    ["2026-09-26T20:00", fair, opens], // more than a week
  ] as [string | null, Partial<AllEventsRawEvent>?, string?][]) {
    expect({ localEnd, overrides, start, end: end(localEnd, overrides, start) }).toEqual({ localEnd, overrides, start, end: null });
  }
});

test("a field of the list that is missing or malformed costs only itself", () => {
  const times = [undefined, null, "", "soon", {}, [], true, "1e400", 1e300, -1];
  for (const bad of times) {
    const events = parseListingPage(withList((item) => ({ ...item, end_time: bad })));
    expect(events.map((event) => toOccurrence(event, NOW)?.endsAt)).toEqual(Array(45).fill(null));
    expect(events.filter((event) => event.organiserName !== null)).toHaveLength(12);
  }
  for (const custom_params of [undefined, null, [], "x", {}, { merged_lookup: "comedy" }, { merged_lookup: [null, 3, {}] }]) {
    const events = parseListingPage(withList((item) => ({ ...item, custom_params, organizer: 7 })));
    expect(events.map((event) => toOccurrence(event, NOW)?.fallbackKind)).toEqual(Array(45).fill(null));
    expect(events.filter((event) => toOccurrence(event, NOW)?.endsAt)).toHaveLength(18);
  }
  // An entry that is not an event leaves the others as they are.
  const lost = String(listed[20]!.event_id);
  const others = (html: string) => parseListingPage(html).filter((event) => event.id !== lost);
  const broken = withList((item) => (item === listed[20] ? null : item));
  expect(others(broken)).toEqual(others(fixture));
  expect(parseListingPage(broken).find((event) => event.id === lost)).toMatchObject({ localEnd: null, labels: [] });
});

test("the title wins over a label, and no label ever makes a tag", async () => {
  const db = memoryDb();
  const labels = ["constructor", "beginners", "solo-friendly", "women-only", "free", "telugu", "outdoor", "expo", "comedy", "music"];
  const store = (id: string, title: string) => {
    const raw = rawEvent({ id, title, labels, venueName: `Hall ${id}`, priceText: null });
    return { id, raw, occurrences: [toOccurrence(raw, NOW)!] };
  };
  const items = [store("1", "Going Nowhere"), store("2", "Pottery for Two")];
  await runSync({ db, now: () => NOW, fetchedBySource: { allevents: items } });
  expect(db.query("SELECT title, category, is_free FROM event ORDER BY title").all()).toEqual([
    { title: "Going Nowhere", category: "comedy", is_free: 0 },
    { title: "Pottery for Two", category: "workshop", is_free: 0 },
  ]);
  expect(db.query("SELECT tag_id FROM event_tag").all()).toEqual([{ tag_id: "activity:pottery" }]);
});

test("a stored event gains its end and kind at the next sync, loses an end that is no longer sent, and nobody is told", async () => {
  const db = memoryDb();
  let now = NOW;
  const sync = async (overrides: Partial<AllEventsRawEvent>) => {
    now = new Date(now.getTime() + 3_600_000);
    const raw = rawEvent({ title: "Going Nowhere", ...overrides });
    await runSync({ db, now: () => now, fetchedBySource: { allevents: [{ id: raw.id, raw, occurrences: [toOccurrence(raw, now)!] }] } });
    // Once when the change is seen and once after it has settled.
    let told = queueEventChanges(db, now);
    now = new Date(now.getTime() + 3_600_000);
    told += queueEventChanges(db, now);
    return { told, event: db.query("SELECT id, ends_at AS endsAt, category FROM event").get() as { id: string } };
  };
  const { event } = await sync({});
  expect(event).toMatchObject({ endsAt: null, category: "other" });
  setEventSaved(db, seedMember(db, now), event.id, true, now);

  const facts = {
    localStart: Date.parse("2026-09-19T18:00Z") / 1000,
    localEnd: Date.parse("2026-09-19T21:00Z") / 1000,
    labels: ["comedy"],
  };
  const gained = { id: event.id, endsAt: "2026-09-19T15:30:00.000Z", category: "comedy" };
  expect(await sync(facts)).toEqual({ told: 0, event: gained } as never);
  expect(await sync({ ...facts, localEnd: facts.localEnd + 3600 })).toMatchObject({
    told: 0,
    event: { endsAt: "2026-09-19T16:30:00.000Z" },
  });
  expect(await sync({ ...facts, localEnd: facts.localStart })).toMatchObject({ told: 0, event: { id: event.id, endsAt: null } });
  // The same member does hear of a start that moves.
  expect(await sync({ startsAtText: "Sat, 19 Sep \u2022 08:00 PM" })).toMatchObject({ told: 1, event: { id: event.id } });
});

test("every event of the page has its poster, as a JPEG a link preview can show", () => {
  const posters = parseListingPage(fixture).map((event) => event.imageUrl);
  expect(posters[0]).toBe(
    "https://cdn-az.allevents.in/events4/banners/de81e440-aaf5-11f1-8ed1-0da50d238dff-rimg-w1200-h600-dcf8f8f8-gmir.jpg?v=1788810840",
  );
  expect(new Set(posters).size).toBe(45);
  for (const poster of posters) expect(poster).toMatch(/^https:\/\/cdn(-az|2)\.allevents\.in\/(events\d+\/banners|thumbs)\/(?!.*\.avif)/);
  expect(toOccurrence(parseListingPage(fixture)[0]!, NOW)?.imageUrl).toBe(posters[0]);
});

test("a poster address we cannot read never costs the event or leads elsewhere", () => {
  // As the page's JSON writes it, with its slashes escaped.
  const first = fixture.match(/"image":("https:[^"]+\.avif")/)![1]!;
  const withImage = (image: string) => parseListingPage(fixture.replace(first, () => JSON.stringify(image)))[0]!.imageUrl;
  const copy = (address: string) => `https://cdn-ip.allevents.in/s/rs:fill:500:250/${Buffer.from(address).toString("base64url")}.avif`;
  for (const address of ["https://elsewhere.example/a.jpg", "javascript:alert(1)", "https://cdn2.allevents.in/a b.jpg", "\u0000\u0001"]) {
    expect(withImage(copy(address))).toBe(copy(address));
  }
  expect(withImage("https://cdn2.allevents.in/plain.jpg")).toBe("https://cdn2.allevents.in/plain.jpg");
  expect(withImage("http://cdn2.allevents.in/plain.jpg")).toBeNull();
  expect(withImage("")).toBeNull();
});
