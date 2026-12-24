import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import type { SearchLog, View } from "@turnout/contract/app/stats";
import { apiResponse } from "../src/admin/server.js";
import { recordClick, setEventSaved, setFollow } from "../src/social/activity.js";
import { eraseMember } from "../src/social/deletion.js";
import { markAttended } from "../src/social/reviews.js";
import { recordMemberStats, recordSearch, recordSiteView, setLocation } from "../src/social/stats.js";
import { seedMember, seedShow } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

const HOUR = 3_600_000;
/** Tuesday 27 October 2026, 11:30 IST. */
const NOW = new Date("2026-10-27T06:00:00.000Z");
const at = (hours: number) => new Date(NOW.getTime() + hours * HOUR);
const MADHAPUR = { lat: 17.4486, lng: 78.3908, accuracyM: null };
const GACHIBOWLI = { lat: 17.4401, lng: 78.3489, accuracyM: null };

// biome-ignore lint/suspicious/noExplicitAny: the shapes are asserted below, field by field.
type Json = any;

/** Two hosts. org-1 has the events ev-1 and ev-2 and a reel on ev-1; org-2 has ev-3. ev-4 has no host. */
function world() {
  const db = memoryDb();
  const excludedMembers: string[] = [];
  const stamp = at(-1000).toISOString();
  for (const id of ["ev-1", "ev-2", "ev-3", "ev-4"]) seedShow(db, { id, title: `Title ${id}`, startsAt: at(48).toISOString() });
  for (const [id, name] of [
    ["org-1", "Board Room Club"],
    ["org-2", "Lakeside Runners"],
  ] as const)
    db.query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES (?1, ?2, ?1, ?3, ?3)").run(id, name, stamp);
  db.exec("UPDATE organiser SET website = 'https://club.example', instagram = 'boardroom' WHERE id = 'org-1'");
  db.query("INSERT INTO series (id, organiser_id, title, created_at, updated_at) VALUES ('ser-1', 'org-1', 'Saturdays', ?1, ?1)").run(
    stamp,
  );
  db.exec("UPDATE event SET organiser_id = 'org-1' WHERE id IN ('ev-1', 'ev-2')");
  db.exec("UPDATE event SET organiser_id = 'org-2' WHERE id = 'ev-3'");
  db.query("INSERT INTO reel (id, event_id, source, shortcode, created_at) VALUES ('reel-1', 'ev-1', 'instagram', 'AAAA1', ?)").run(stamp);
  const get = async (path: string): Promise<{ status: number; body: Json }> => {
    const response = await apiResponse(
      {
        read: db,
        write: db,
        excludedMembers,
        agentRunsDir: "/nonexistent",
        now: () => NOW,
        startRun: () => ({ runId: "r", logPath: "x" }),
      },
      new Request(`http://127.0.0.1:3001${path}`),
    );
    return { status: response.status, body: await response.json() };
  };
  return { db, get, excludedMembers };
}

const look = (db: Database, member: string, when: Date, ...views: View[]) => recordMemberStats(db, member, { views, searches: [] }, when);
const event = (id: string, source: View["source"] = "home"): View => ({ kind: "event", id, source });

describe("counting people", () => {
  test("two opens on one day by one person are 1 person and 2 opens, and the next day is another person", async () => {
    const { db, get } = world();
    const asha = seedMember(db, NOW, { phoneIndex: 0 });
    look(db, asha, NOW, event("ev-1"));
    look(db, asha, at(1), event("ev-1", "reel"));
    const today = (await get("/api/numbers?days=1")).body;
    expect(today.views).toEqual({ people: 1, times: 2 });
    expect(today.events).toEqual([expect.objectContaining({ id: "ev-1", hostName: "Board Room Club", people: 1, opens: 2 })]);

    look(db, asha, at(-24), event("ev-1"));
    const week = (await get("/api/numbers?days=7")).body;
    expect(week.views).toEqual({ people: 2, times: 3 });
    expect(week.range).toEqual({ from: "2026-10-21", to: "2026-10-27" });
    // Every day of the range has a line, the empty ones too.
    expect(week.days.map((d: Json) => [d.day, d.people, d.opens])).toEqual([
      ["2026-10-21", 0, 0],
      ["2026-10-22", 0, 0],
      ["2026-10-23", 0, 0],
      ["2026-10-24", 0, 0],
      ["2026-10-25", 0, 0],
      ["2026-10-26", 1, 1],
      ["2026-10-27", 1, 2],
    ]);
  });

  test("one person who looks at two events of a host is one person for the host and one for each event", async () => {
    const { db, get } = world();
    const asha = seedMember(db, NOW, { phoneIndex: 0 });
    look(db, asha, NOW, event("ev-1"), event("ev-2"), event("ev-4"));
    const { body } = await get("/api/numbers");
    expect(body.hosts).toEqual([{ id: "org-1", name: "Board Room Club", people: 1, opens: 2, saves: 0, taps: 0 }]);
    expect(body.events.map((e: Json) => [e.id, e.people, e.hostName])).toEqual([
      ["ev-1", 1, "Board Room Club"],
      ["ev-2", 1, "Board Room Club"],
      ["ev-4", 1, null],
    ]);
    expect(body.views).toEqual({ people: 1, times: 3 });
  });

  test("hosts and events are listed by people, with their saves and booking taps", async () => {
    const { db, get } = world();
    const [asha, bala] = [seedMember(db, NOW, { phoneIndex: 0 }), seedMember(db, NOW, { phoneIndex: 1 })];
    look(db, asha, NOW, event("ev-1"), event("ev-1"), event("ev-1"), event("ev-3"));
    look(db, bala, NOW, event("ev-3"));
    setEventSaved(db, asha, "ev-3", true, NOW);
    const tap = { channel: "app", anonId: null, refCode: null, now: NOW } as const;
    recordClick(db, { ...tap, eventId: "ev-3", memberId: asha });
    recordClick(db, { ...tap, eventId: "ev-3", memberId: asha });
    const { body } = await get("/api/numbers");
    expect(body.hosts.map((h: Json) => [h.id, h.people, h.opens, h.saves, h.taps])).toEqual([
      ["org-2", 2, 2, 1, 2],
      ["org-1", 1, 3, 0, 0],
    ]);
    expect(body.events.map((e: Json) => [e.id, e.people, e.saves, e.taps])).toEqual([
      ["ev-3", 2, 1, 2],
      ["ev-1", 1, 0, 0],
    ]);
    expect([body.saves, body.booking]).toEqual([1, { people: 1, times: 2 }]);
    expect(body.days.at(-1)).toEqual({ day: "2026-10-27", people: 2, opens: 5, taps: 2 });
  });

  test("a tap at 00:15 IST belongs to the new day, and the taps of erased members are never more than one person a day", async () => {
    const { db, get } = world();
    const members = [seedMember(db, NOW, { phoneIndex: 0 }), seedMember(db, NOW, { phoneIndex: 1 })];
    const lateNight = new Date("2026-10-26T18:45:00.000Z");
    for (const memberId of members)
      recordClick(db, { eventId: "ev-1", channel: "app", memberId, anonId: null, refCode: null, now: lateNight });
    const days = async () => (await get("/api/numbers?days=2")).body.days.map((d: Json) => d.taps);
    expect(await days()).toEqual([0, 2]);
    expect((await get("/api/numbers/org-1?days=1")).body.booking).toMatchObject({ people: 2, times: 2 });
    for (const id of members) eraseMember(db, id, { kind: "self" }, NOW);
    expect((await get("/api/numbers/org-1?days=1")).body.booking).toMatchObject({ people: 1, times: 2 });
  });
});

describe("one host", () => {
  test("every number of the host, and nothing of another host's", async () => {
    const { db, get } = world();
    const [asha, bala] = [seedMember(db, NOW, { phoneIndex: 0 }), seedMember(db, NOW, { phoneIndex: 1 })];
    look(
      db,
      asha,
      NOW,
      { kind: "reel_seen", id: "reel-1", source: "reel" },
      { kind: "reel_seen", id: "reel-1", source: "reel" },
      { kind: "reel_watched", id: "reel-1", source: "reel" },
      event("ev-1", "reel"),
      event("ev-1", "saved"),
      event("ev-2"),
      { kind: "host", id: "org-1", source: "event" },
      { kind: "host_website", id: "org-1", source: "host" },
      { kind: "host_website", id: "org-1", source: "host" },
      { kind: "host_instagram", id: "org-1", source: "host" },
      // Another host's.
      event("ev-3"),
      { kind: "host", id: "org-2", source: "event" },
    );
    look(db, bala, NOW, { kind: "reel_seen", id: "reel-1", source: "reel" });
    recordSiteView(db, "event", "ev-1", { ip: "192.0.2.1", userAgent: "a" }, NOW);
    setEventSaved(db, asha, "ev-1", true, NOW);
    setEventSaved(db, asha, "ev-3", true, NOW);
    // Following the host and its series is one new follower.
    setFollow(db, asha, "organiser", "org-1", true, NOW);
    setFollow(db, asha, "series", "ser-1", true, NOW);
    setFollow(db, bala, "organiser", "org-2", true, NOW);
    const tap = { eventId: "ev-2", refCode: null, now: NOW };
    recordClick(db, { ...tap, channel: "app", memberId: bala, anonId: null });
    recordClick(db, { ...tap, channel: "app", memberId: bala, anonId: null });
    recordClick(db, { ...tap, channel: "web", memberId: null, anonId: "cookie-1" });
    db.query("UPDATE event SET starts_at = ? WHERE id = 'ev-2'").run(at(-5).toISOString());
    for (const [index, member] of [asha, bala].entries()) {
      expect(markAttended(db, member, "ev-2", NOW).ok).toBe(true);
      db.query(
        `INSERT INTO review (id, event_id, member_id, attendance_id, rating, newcomer_friendly, was_welcomed, would_return, state, created_at, updated_at)
         SELECT 'rev-' || ?1, event_id, member_id, id, ?2, 'yes', 1, 1, ?3, ?4, ?4 FROM attendance WHERE member_id = ?5`,
      ).run(String(index), index === 0 ? 5 : 1, index === 0 ? "visible" : "hidden", NOW.toISOString(), member);
    }

    const { status, body } = await get("/api/numbers/org-1");
    expect(status).toBe(200);
    expect(body).toMatchObject({
      host: { id: "org-1", name: "Board Room Club" },
      reelSeen: { people: 2, times: 3 },
      reelWatched: { people: 1, times: 1 },
      openedFromReel: { people: 1, times: 1 },
      eventViews: { people: 2, times: 4 },
      pageViews: { people: 1, times: 1 },
      saves: 1,
      followers: 1,
      booking: { people: 2, times: 3 },
      website: { people: 1, times: 2 },
      instagram: { people: 1, times: 1 },
      went: 2,
      // The hidden review counts nowhere.
      reviews: { count: 1, average: 5 },
    });
    expect(body.bookingByChannel.map((c: Json) => [c.key, c.people, c.times])).toEqual([
      ["app", 1, 2],
      ["web", 1, 1],
    ]);
    expect(body.sources.map((s: Json) => [s.key, s.people])).toEqual([
      ["home", 1],
      ["reel", 1],
      ["saved", 1],
      ["site", 1],
    ]);
    expect(body.events.map((e: Json) => [e.id, e.people, e.opens, e.fromReel, e.saves, e.tapPeople, e.taps, e.went])).toEqual([
      ["ev-1", 2, 3, 1, 1, 0, 0, 0],
      ["ev-2", 1, 1, 0, 0, 2, 3, 2],
    ]);
    expect(body.summary).toBe(
      [
        "Board Room Club on Turnout",
        "Mon, 28 Sept to Tue, 27 Oct",
        "",
        "Tapped to book: 3 taps in 2 visits",
        "Your events: opened 4 times in 2 visits",
        "Your host page: 1 visit",
        "Your reels: seen in 2 visits, watched in 1, event opened in 1",
        "Events saved: 1 time",
        "New followers: 1",
        "Went to your website: 2 taps",
        "Went to your Instagram: 1 tap",
        "Said they went: 2",
        "Reviews: 1, average 5 out of 5",
        "",
        "A visit is one person on one day. A tap opens your booking page or your chat. We can't see who then booked.",
      ]
        .join("\n")
        // "Sep" or "Sept", by the ICU version of the machine.
        .replace("Sept", body.summary.includes("Sept") ? "Sept" : "Sep"),
    );
  });

  test("our own accounts' saves, follows and visits are in no number, and their review is, as on the host's page", async () => {
    const { db, get, excludedMembers } = world();
    const [ours, bala] = [seedMember(db, NOW, { phoneIndex: 0 }), seedMember(db, NOW, { phoneIndex: 1 })];
    const act = (member: string) => {
      setEventSaved(db, member, "ev-1", true, NOW);
      setFollow(db, member, "organiser", "org-1", true, NOW);
      db.query("UPDATE event SET starts_at = ? WHERE id = 'ev-2'").run(at(-5).toISOString());
      expect(markAttended(db, member, "ev-2", NOW).ok).toBe(true);
    };
    excludedMembers.push(ours);
    act(ours);
    db.query(
      `INSERT INTO review (id, event_id, member_id, attendance_id, rating, newcomer_friendly, was_welcomed, would_return, state, created_at, updated_at)
       SELECT 'rev-1', event_id, member_id, id, 4, 'yes', 1, 1, 'visible', ?1, ?1 FROM attendance`,
    ).run(NOW.toISOString());
    expect((await get("/api/numbers")).body.saves).toBe(0);
    expect((await get("/api/numbers/org-1")).body).toMatchObject({ saves: 0, followers: 0, went: 0, reviews: { count: 1, average: 4 } });
    act(bala);
    look(db, bala, NOW, event("ev-1"));
    const { body } = await get("/api/numbers");
    expect([body.saves, body.hosts[0].saves, body.events[0].saves]).toEqual([1, 1, 1]);
    expect((await get("/api/numbers/org-1")).body).toMatchObject({ saves: 1, followers: 1, went: 1, reviews: { count: 1, average: 4 } });
  });

  test("an area with fewer than 10 visits has no number, on the page or in the message", async () => {
    const { db, get } = world();
    const asha = seedMember(db, NOW, { phoneIndex: 0 });
    setLocation(db, asha, GACHIBOWLI, NOW);
    // Ten days of one person are ten visits, the smallest number that shows.
    for (let day = 0; day < 10; day++) look(db, asha, at(-24 * day), event("ev-1"));
    setLocation(db, asha, MADHAPUR, NOW);
    for (let day = 10; day < 19; day++) look(db, asha, at(-24 * day), event("ev-1"));
    const { body } = await get("/api/numbers/org-1");
    expect(body.areas).toEqual([
      { area: "gachibowli", people: 10 },
      { area: "madhapur", people: null },
    ]);
    expect(body.summary.toLowerCase()).not.toContain("gachibowli");
    // No taps is said too: it is the number a host asks for first.
    expect(body.summary).toContain("\nTapped to book: 0 taps\n");
    // Our own page shows the number.
    expect((await get("/api/numbers")).body.areas).toEqual([
      { area: "gachibowli", people: 10 },
      { area: "madhapur", people: 9 },
    ]);
  });

  test("a host nobody looked at has zeros and says so, and an unknown host is a 404", async () => {
    const { get } = world();
    const { body } = await get("/api/numbers/org-2?from=2026-10-01&to=2026-10-01");
    expect(body).toMatchObject({ eventViews: { people: 0, times: 0 }, reviews: { count: 0, average: null }, events: [], areas: [] });
    expect(body.summary).toBe("Lakeside Runners on Turnout\nThu, 1 Oct\n\nNothing to count in these days yet.");
    expect((await get("/api/numbers/nobody")).status).toBe(404);
  });
});

describe("searches", () => {
  let next = 0;
  const type = (
    db: Database,
    text: string,
    results: number,
    area: string | null,
    o: { opened?: string; hours?: number; id?: string } = {},
  ) => {
    const search: SearchLog = { id: o.id ?? `search-${next++}`, text, results, openedEventId: o.opened ?? null };
    recordSearch(db, search, area === null ? "map" : "app", area, at(o.hours ?? 0));
  };

  test("the same words count together whatever their case and spaces, and what was not found comes with its latest result", async () => {
    const { db, get } = world();
    type(db, "Board Games", 0, "madhapur", { hours: -3 });
    type(db, "boardgames", 0, "kondapur", { hours: -2 });
    type(db, "board  games", 3, null, { hours: -1, opened: "ev-1" });
    type(db, "trek", 0, "madhapur");
    type(db, "comedy", 6, "madhapur", { hours: -1, opened: "ev-2" });
    type(db, "too old", 0, "madhapur", { hours: -24 * 40 });
    const { body } = await get("/api/searches");
    expect(body.searches).toBe(5);
    expect(body.top.map((g: Json) => [g.text, g.searches, g.averageResults, g.opened])).toEqual([
      ["board  games", 3, 1, 1],
      ["trek", 1, 0, 0],
      ["comedy", 1, 6, 1],
    ]);
    expect(body.missing.map((g: Json) => [g.text, g.notFound, g.lastResults])).toEqual([
      ["board  games", 2, 3],
      ["trek", 1, 0],
    ]);
    expect(body.areas).toEqual([
      { area: "madhapur", searches: 3, notFound: 2 },
      { area: "kondapur", searches: 1, notFound: 1 },
      { area: "unknown", searches: 1, notFound: 0 },
    ]);
    expect(body.latest.map((s: Json) => s.text)).toEqual(["trek", "comedy", "board  games", "boardgames", "Board Games"]);
    expect(body.latest.find((s: Json) => s.text === "comedy")).toMatchObject({ openedTitle: "Title ev-2", place: "app", area: "madhapur" });
  });

  test("within one hour the search written last is the latest", async () => {
    const { db, get } = world();
    for (const [minute, results] of [0, 2, 0, 4].entries()) type(db, "chess", results, null, { hours: minute / 60 });
    const { body } = await get("/api/searches");
    expect(body.missing).toEqual([expect.objectContaining({ notFound: 2, lastResults: 4, lastAt: "2026-10-27T05:30:00.000Z" })]);
    expect(body.latest.map((s: Json) => s.results)).toEqual([4, 0, 2, 0]);
  });

  test("an area narrows the lists and leaves the table of areas whole", async () => {
    const { db, get } = world();
    type(db, "trek", 0, "madhapur");
    type(db, "chess", 0, null);
    const { body } = await get("/api/searches?area=unknown");
    expect([body.searches, body.latest.map((s: Json) => s.text), body.missing.length]).toEqual([1, ["chess"], 1]);
    expect(body.areas).toHaveLength(2);
  });
});

test("a range is whole days in India, given both ends, and at most 366 of them", async () => {
  const { get } = world();
  expect((await get("/api/numbers?from=2026-10-01&to=2026-10-03")).body.days.map((d: Json) => d.day)).toEqual([
    "2026-10-01",
    "2026-10-02",
    "2026-10-03",
  ]);
  expect((await get("/api/numbers?from=2025-10-28&to=2026-10-28")).body.days).toHaveLength(366);
  for (const query of [
    "from=2026-10-01",
    "to=2026-10-01",
    "from=2026-10-03&to=2026-10-01",
    "from=2025-10-27&to=2026-10-28",
    "from=2026-13-01&to=2026-13-02",
    "days=0",
    "days=367",
    "days=x",
  ])
    for (const path of ["/api/numbers", "/api/numbers/org-1", "/api/searches"])
      expect([query, path, (await get(`${path}?${query}`)).status]).toEqual([query, path, 400]);
});
