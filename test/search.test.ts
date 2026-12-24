import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { eventListResponseSchema } from "@turnout/contract/events";
import { AREA_CENTRES } from "../src/catalog/area.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { addMuteRule, removeMuteRule } from "../src/curation/mute.js";
import { type PutEvent, putEvent } from "../src/ingestion/putEvent.js";
import { migrate } from "../src/migrate.js";
import { openDb } from "../src/utils/openDb.js";
import { siteResponse } from "../src/web/index.js";
import { memoryDb } from "./helpers.js";

/** Wednesday 9 September 2026, 5:30 pm in Hyderabad. */
const NOW = new Date("2026-09-09T12:00:00.000Z");
const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000).toISOString();

type Listed = Omit<Partial<PutEvent>, "id" | "venueId"> & { title: string; about?: string; area?: keyof typeof AREA_CENTRES };

/** Lists one event, a day from now in Uppal unless it says otherwise. Its id is its title. */
function list(db: Database, { about, area = "uppal", ...event }: Listed): void {
  const venueName = event.venueName ?? `The ${area} hall`;
  const { lat, lng } = AREA_CENTRES[area];
  const venueId = resolveVenueId(db, { name: venueName, area, latitude: lat, longitude: lng });
  putEvent(db, { startsAt: hours(24), at: hours(0), area, ...event, venueName, id: event.title, venueId });
  if (about) db.query("UPDATE event SET description = ? WHERE id = ?").run(about, event.title);
}

async function find(db: Database, query: Record<string, string> | string, now = NOW) {
  const params = new URLSearchParams(typeof query === "string" ? { q: query } : query);
  const response = siteResponse(db, new Request(`http://localhost/api/events?${params}`), () => now);
  if (response.status !== 200) return { status: response.status, match: undefined, total: undefined, found: [] };
  const body = eventListResponseSchema.parse(await response.json());
  expect(body.next_cursor === null || !params.has("q")).toBe(true);
  return { status: 200, match: body.match, total: body.total, found: body.events.map((event) => event.id), next: body.next_cursor };
}

function guide(): Database {
  const db = memoryDb();
  list(db, { title: "Clay evening", category: "workshop", venueName: "Pottery Lab", startsAt: hours(30) });
  list(db, { title: "Pottery for beginners", category: "workshop", startsAt: hours(200) });
  list(db, { title: "Badminton doubles", category: "sports", organiser: "Smash Club" });
  list(db, { title: "Laugh riot", category: "comedy", area: "gachibowli", startsAt: hours(75) }); // Saturday
  list(db, { title: "Standup night", category: "comedy", area: "kukatpally", startsAt: hours(3) }); // tonight
  list(db, { title: "Stand up special", category: "comedy", area: "hitec-city", startsAt: hours(27) }); // tomorrow
  list(db, { title: "Weekend trekking", category: "sports", about: "A slow walk with chai at the top.", startsAt: hours(90) });
  return db;
}

describe("GET /api/events?q=", () => {
  test("a sale tagged as trade does not answer a search for jobs", async () => {
    const db = guide();
    list(db, { title: "Bandhani saree sale" });
    expect(db.query("SELECT count(*) AS n FROM event_tag WHERE tag_id = 'audience:trade'").get()).toEqual({ n: 1 });
    expect((await find(db, "jobs")).match).not.toBe("exact");
  });

  test("finds an event by its title, kind, host, venue, area and description, and says the match is exact", async () => {
    const db = guide();
    expect(await find(db, "badminton")).toMatchObject({ match: "exact", found: ["Badminton doubles"] });
    expect((await find(db, "comedy")).found.sort()).toEqual(["Laugh riot", "Stand up special", "Standup night"]);
    expect((await find(db, "smash club")).found).toEqual(["Badminton doubles"]);
    expect((await find(db, "Gachibowli")).found).toEqual(["Laugh riot"]);
    expect((await find(db, "chai")).found).toEqual(["Weekend trekking"]);
    // The title counts for more than the venue, so the later event comes first.
    expect((await find(db, "pottery")).found).toEqual(["Pottery for beginners", "Clay evening"]);
  });

  test("events that match equally well come in time order, with or without a description", async () => {
    const db = memoryDb();
    list(db, { title: "Quiz late", startsAt: hours(50) });
    list(db, { title: "Quiz early", startsAt: hours(5), about: "words ".repeat(60) });
    list(db, { title: "Quiz middle", startsAt: hours(20) });
    expect((await find(db, "quiz")).found).toEqual(["Quiz early", "Quiz middle", "Quiz late"]);
  });

  test("the title counts for the most in a small guide too, where a word most events have weighs next to nothing", async () => {
    const db = memoryDb();
    list(db, { title: "Making bowls", about: "All about pottery.", startsAt: hours(5) });
    list(db, { title: "Clay evening", venueName: "Pottery Lab", startsAt: hours(30) });
    list(db, { title: "Pottery for beginners", startsAt: hours(200) });
    expect((await find(db, "pottery")).found).toEqual(["Pottery for beginners", "Clay evening", "Making bowls"]);
  });

  test("matches word endings, a half typed last word, and compounds written either way", async () => {
    const db = guide();
    expect((await find(db, "trek")).found).toEqual(["Weekend trekking"]);
    expect((await find(db, "treks")).found).toEqual(["Weekend trekking"]);
    expect((await find(db, "badm")).found).toEqual(["Badminton doubles"]);
    // The index holds "trek", which none of these is the start of.
    for (const q of ["trekk", "trekki", "trekkin", "trekking"])
      expect({ q, ...(await find(db, q)) }).toMatchObject({ q, match: "exact", found: ["Weekend trekking"] });
    for (const q of ["standup", "stand up", "stand-up comedy", "standu"]) {
      expect({ q, found: (await find(db, q)).found.sort() }).toEqual({ q, found: ["Stand up special", "Standup night"] });
    }
  });

  test("a half typed word is finished only as a word the events have, so a name does not find a word it looks like", async () => {
    const db = memoryDb();
    list(db, { title: "Late show", about: "Just come along." });
    // "justing" and "lating" are no words, and their stems are "just" and "late".
    for (const q of ["justin", "latin"]) expect({ q, ...(await find(db, q)) }).toMatchObject({ q, match: "closest", total: 0, found: [] });
    list(db, { title: "The game room", about: "Gaming all day." });
    expect(await find(db, "gami")).toMatchObject({ match: "exact", found: ["The game room"] });
  });

  test("an area is found by its other names, and only by the whole name", async () => {
    const db = guide();
    expect((await find(db, "comedy in kphb")).found).toEqual(["Standup night"]);
    expect((await find(db, "comedy hitech city")).found).toEqual(["Stand up special"]);
    expect((await find(db, "comedy hitech")).found).toEqual(["Stand up special"]);
    // "golf edge" and "isb" are names for Gachibowli. Golf is not, and an event nobody lists has to show up as not found.
    expect(await find(db, "golf")).toMatchObject({ match: "closest", found: [] });
  });

  test("today, tonight, tomorrow and the weekend are dates, and filler words are dropped", async () => {
    const db = guide();
    expect((await find(db, "comedy tonight")).found).toEqual(["Standup night"]);
    expect((await find(db, "comedy shows today")).found).toEqual(["Standup night"]);
    expect((await find(db, "comedy tomorrow")).found).toEqual(["Stand up special"]);
    expect((await find(db, "comedy this weekend")).found).toEqual(["Laugh riot"]);
    expect(await find(db, "things to do this weekend in hyderabad")).toMatchObject({
      match: "exact",
      found: ["Laugh riot", "Weekend trekking"],
    });
    // Only filler: everything to come, soonest first.
    expect((await find(db, "events near me")).found[0]).toBe("Standup night");
  });

  test("a timed event leaves once it starts, and one with only a date stays until its day ends", async () => {
    const db = memoryDb();
    list(db, { title: "Expo timed", startsAt: hours(-1) });
    list(db, { title: "Expo dated", startsAt: "2026-09-08T18:30:00.000Z", timeKind: "date-only" });
    for (const q of ["expo", "expo today", "expo tonight"])
      expect({ q, ...(await find(db, q)) }).toMatchObject({ q, found: ["Expo dated"] });
    expect((await find(db, "expo", new Date("2026-09-09T18:31:00.000Z"))).found).toEqual([]);
    // `from` cannot bring back what has started.
    expect((await find(db, { q: "expo", from: "2026-09-01" })).found).toEqual(["Expo dated"]);
  });

  test("whatever is typed is words, never search syntax", async () => {
    const db = guide();
    const typed = [
      '"',
      '"pottery',
      "pottery OR badminton",
      "title:pottery",
      "pottery*",
      "-pottery",
      "(",
      "NEAR(a b)",
      "'); DROP",
      "\u0000",
      "🎉",
    ];
    for (const q of [...typed, "పాట కచేరీ", "\ud83d", "a".repeat(100), "^x + y", "{a b}: c"]) {
      expect({ q, status: (await find(db, q)).status }).toEqual({ q, status: 200 });
    }
    expect((await find(db, '"pottery" (beginners)')).found).toEqual(["Pottery for beginners"]);
    expect((await find(db, "pottery AND badminton")).match).toBe("closest");
  });

  test("nothing matched: the closest by spelling or by the most words, marked as closest", async () => {
    const db = guide();
    expect(await find(db, "badmintn")).toMatchObject({ match: "closest", found: ["Badminton doubles"] });
    expect(await find(db, "gachiboli")).toMatchObject({ match: "closest", found: ["Laugh riot"] });
    const mixed = await find(db, "badmintn beginners pottery");
    expect(mixed.match).toBe("closest");
    expect(mixed.found[0]).toBe("Pottery for beginners");
    expect(mixed.found).toContain("Badminton doubles");
    // Words that only share an ending with something listed are not close.
    expect(await find(db, "kayaking")).toMatchObject({ match: "closest", found: [] });
    for (let i = 0; i < 15; i += 1) list(db, { title: `Karaoke ${i}` });
    const near = await find(db, "kareoke");
    // Near misses are no results, so the total is what is shown.
    expect([near.match, near.found.length, near.total]).toEqual(["closest", 10, 10]);
  });

  test("a wrong letter in the middle of a short word still finds the event, and a four-letter word is not corrected", async () => {
    const db = memoryDb();
    list(db, { title: "Live music evening" });
    list(db, { title: "Tree planting" });
    for (const q of ["muzic", "musik"])
      expect({ q, ...(await find(db, q)) }).toMatchObject({ q, match: "closest", found: ["Live music evening"] });
    expect(await find(db, "trek")).toMatchObject({ match: "closest", total: 0, found: [] });
  });

  test("a muted, delisted or past event is not found, and one that is months away is", async () => {
    const db = guide();
    addMuteRule(db, "title", "Badminton doubles");
    list(db, { title: "Pottery gone", state: "delisted" });
    list(db, { title: "Pottery past", startsAt: hours(-48) });
    list(db, { title: "Pottery next year", startsAt: hours(24 * 390) });
    expect((await find(db, "badminton")).found).toEqual([]);
    expect((await find(db, "pottery")).found.sort()).toEqual(["Clay evening", "Pottery for beginners", "Pottery next year"]);
  });

  test("a run shows once, on its earliest date still to come", async () => {
    const db = memoryDb();
    for (const [title, n] of [
      ["Play c", 60],
      ["Play a", -5],
      ["Play b", 10],
    ] as const) {
      list(db, { title, startsAt: hours(n), sourceEventId: "play", slotId: title });
    }
    expect((await find(db, "play")).found).toEqual(["Play b"]);
  });

  test("the other filters still apply", async () => {
    const db = guide();
    expect((await find(db, { q: "comedy", area: "gachibowli" })).found).toEqual(["Laugh riot"]);
    expect((await find(db, { q: "beginners", category: "sports" })).found).toEqual([]);
    const { lat, lng } = AREA_CENTRES.gachibowli;
    const near = { q: "comedy", lat: String(lat), lng: String(lng) };
    expect((await find(db, { ...near, radius_km: "1" })).found).toEqual(["Laugh riot"]);
    expect((await find(db, near)).found).toHaveLength(3);
    expect((await find(db, { q: "comedy", from: "2026-09-12", to: "2026-09-12" })).found).toEqual(["Laugh riot"]);
    expect((await find(db, { q: "comedy", limit: "1" })).found).toHaveLength(1);
  });

  test("at most 50 come back with the number that matched, a blank q is no search and a long one is refused", async () => {
    const db = memoryDb();
    for (let i = 0; i < 60; i += 1) list(db, { title: `Quiz ${i}` });
    list(db, { title: "Chess open" });
    for (const [q, limit, shown, total] of [
      ["quiz", "200", 50, 60],
      ["quiz", "1", 1, 60],
      // Only filler: everything matches.
      ["events", "200", 50, 61],
      ["chess", "200", 1, 1],
    ] as const) {
      const page = await find(db, { q, limit });
      expect([q, page.match, page.found.length, page.total]).toEqual([q, "exact", shown, total]);
    }
    expect(await find(db, { q: "   ", limit: "200" })).toMatchObject({ match: undefined, total: undefined, status: 200 });
    expect((await find(db, "x".repeat(101))).status).toBe(400);
  });

  test("what changed is found at once: on this handle, and on a read-only one while another process writes", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "search-"));
    try {
      const file = path.join(dir, "guide.sqlite");
      const writer = openDb(file);
      migrate(writer);
      const reader = openDb(file, { readonly: true });
      for (const db of [reader, writer]) expect((await find(db, "chess")).found).toEqual([]);
      list(writer, { title: "Chess in the park", organiser: "Old Name" });
      for (const db of [reader, writer]) expect((await find(db, "chess")).found).toEqual(["Chess in the park"]);
      writer.query("UPDATE organiser SET name = 'Knight Moves'").run();
      for (const db of [reader, writer]) expect((await find(db, "knight")).found).toEqual(["Chess in the park"]);
      addMuteRule(writer, "title", "Chess in the park");
      for (const db of [reader, writer]) expect((await find(db, "chess")).found).toEqual([]);
      removeMuteRule(writer, "title", "Chess in the park");
      for (const db of [reader, writer]) expect((await find(db, "chess")).found).toEqual(["Chess in the park"]);
      reader.close();
      writer.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("GET /api/events?lat&lng&radius_km&sort=time", () => {
  test("keeps the radius, orders by start time and pages through every event once", async () => {
    const db = memoryDb();
    const centre = AREA_CENTRES.gachibowli;
    // Nearest last, and two at the same instant: distance order and time order differ.
    list(db, { title: "a", venueName: "Close", area: "gachibowli", startsAt: hours(40) });
    list(db, { title: "b", venueName: "Close", area: "gachibowli", startsAt: hours(30) });
    list(db, { title: "c", venueName: "Next door", area: "kondapur", startsAt: hours(30) });
    list(db, { title: "d", venueName: "Next door", area: "kondapur", startsAt: hours(5) });
    list(db, { title: "far", area: "uppal", startsAt: hours(1) });
    const query = { lat: String(centre.lat), lng: String(centre.lng), radius_km: "5", limit: "1" };
    const visit = async (sort: Record<string, string>) => {
      const seen: string[] = [];
      let cursor: string | null | undefined;
      do {
        const page = await find(db, { ...query, ...sort, ...(cursor ? { cursor } : {}) });
        seen.push(...page.found);
        cursor = page.next;
      } while (cursor && seen.length < 10);
      return seen;
    };
    expect(await visit({ sort: "time" })).toEqual(["d", "b", "c", "a"]);
    expect(await visit({})).toEqual(["b", "a", "d", "c"]);
    // A cursor from one order is refused by the other.
    const { next } = await find(db, query);
    expect((await find(db, { ...query, sort: "time", cursor: next! })).status).toBe(400);
  });

  test("an answer to a search or a place is never kept in a cache, and the plain list still is", () => {
    const db = guide();
    const cache = (query: string) =>
      siteResponse(db, new Request(`https://turnout.test/api/events?${query}`), () => NOW).headers.get("cache-control");
    expect(cache("q=pottery")).toBe("no-store");
    expect(cache("lat=17.44&lng=78.35&radius_km=5&sort=time")).toBe("no-store");
    expect(cache("area=gachibowli")).toBe("public, max-age=60");
  });

  test("any other sort is refused, and sort=time alone changes nothing", async () => {
    const db = guide();
    expect((await find(db, { sort: "price" })).status).toBe(400);
    expect((await find(db, { sort: "time" })).found).toEqual((await find(db, {})).found);
  });
});
