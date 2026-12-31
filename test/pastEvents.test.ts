import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { type AdminContext, apiResponse } from "../src/admin/server.js";
import { outboundRedirect } from "../src/app-api/index.js";
import { createSeries, resolveOrganiserId } from "../src/catalog/organiser.js";
import { addMuteRule, countMuted } from "../src/curation/mute.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { addReel } from "../src/social/reels.js";
import { siteResponse } from "../src/web/index.js";
import type { MapCollection } from "../src/web/map/types.js";
import { testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { seedShow } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

/** A listed event stays listed once it is over, for its reviews. These are the places that show or count only what is to come. */

/** Sunday 27 September 2026, 5:30 pm in Hyderabad. */
const NOW = new Date("2026-09-27T12:00:00.000Z");
const hours = (n: number) => new Date(NOW.getTime() + n * 3_600_000).toISOString();

type Show = { startsAt: string; slug?: string; endsAt?: string; timeKind?: "timed" | "date-only"; organiser?: string };
function list(db: Database, id: string, { slug, organiser, ...show }: Show): void {
  seedShow(db, { id, title: `Title ${id}`, startsAt: show.startsAt });
  const venueId = `venue-${id}`;
  putEvent(db, {
    id,
    title: `Title ${id}`,
    venueId,
    venueName: `Hall ${id}`,
    category: "comedy",
    at: hours(-900),
    slug,
    organiser,
    ...show,
  });
}

const get = (db: Database, path: string, now = NOW) => siteResponse(db, new Request(`http://localhost${path}`), () => now);
const title = async (response: Response) => /<h1[^>]*>(.*?)<\/h1>/.exec(await response.text())?.[1];
const ids = async (response: Response) => ((await response.json()) as { events: { id: string }[] }).events.map((event) => event.id);

describe("a slug that several dates share", () => {
  test("finds the date still to come, not one gone by, on the page, the API and the calendar file", async () => {
    const db = memoryDb();
    list(db, "older", { slug: "open-mic", startsAt: hours(-24 * 14) });
    list(db, "old", { slug: "open-mic", startsAt: hours(-24 * 7) });
    list(db, "next", { slug: "open-mic", startsAt: hours(3) });
    expect(await title(await get(db, "/e/open-mic"))).toBe("Title next");
    expect(await get(db, "/api/events/open-mic").json()).toMatchObject({ id: "next" });
    expect(await get(db, "/tools/get_event?id=open-mic").json()).toMatchObject({ id: "next" });
    expect(await get(db, "/e/open-mic.ics").text()).toContain("UID:next@");
    // Each date keeps its own address.
    expect(await get(db, "/api/events/old").json()).toMatchObject({ id: "old" });
    // Once they are all over, it is the last one.
    expect(await get(db, "/api/events/open-mic", new Date(hours(4))).json()).toMatchObject({ id: "next" });
    // Two still to come: the link does not say which.
    list(db, "after", { slug: "open-mic", startsAt: hours(24 * 7) });
    expect(get(db, "/e/open-mic").status).toBe(404);
    // A date we do not show is not one of them.
    addMuteRule(db, "title", "Title after");
    expect(await get(db, "/api/events/open-mic").json()).toMatchObject({ id: "next" });
  });

  test("a date with no time is still to come until its day ends", async () => {
    const db = memoryDb();
    list(db, "yesterday", { slug: "expo", timeKind: "date-only", startsAt: "2026-09-25T18:30:00.000Z" });
    list(db, "today", { slug: "expo", timeKind: "date-only", startsAt: "2026-09-26T18:30:00.000Z" });
    expect(await get(db, "/api/events/expo").json()).toMatchObject({ id: "today" });
  });
});

describe("the event page", () => {
  test("says when the event is over, and then offers no ticket in its JSON-LD and no way to a map that has not got it", async () => {
    const db = memoryDb();
    list(db, "over", { startsAt: hours(-5), endsAt: hours(-1) });
    list(db, "no-end", { startsAt: hours(-24) });
    list(db, "late", { startsAt: hours(-23) });
    // Seen live: a source that gives an end before the start.
    list(db, "bad-end", { startsAt: hours(5), endsAt: hours(-5) });
    list(db, "on", { startsAt: hours(-5), endsAt: hours(1) });
    list(db, "today", { startsAt: "2026-09-26T18:30:00.000Z", timeKind: "date-only" });
    list(db, "next", { startsAt: hours(5) });
    const read = async (id: string) => {
      const html = await get(db, `/e/${id}`).text();
      const jsonLd = JSON.parse(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/.exec(html)![1]!);
      return {
        id,
        over: html.includes('<div class="essentials"><p>This event is over.</p>'),
        offers: "offers" in jsonLd,
        map: html.includes("/map?event="),
      };
    };
    for (const id of ["over", "no-end"]) expect(await read(id)).toEqual({ id, over: true, offers: false, map: false });
    for (const id of ["late", "bad-end", "on", "today", "next"])
      expect(await read(id)).toEqual({ id, over: false, offers: true, map: true });
    // Its calendar file still has the day it was on.
    expect(await get(db, "/e/over.ics").text()).toContain("DTSTART;TZID=Asia/Kolkata:20260927T123000");
  });
});

test("a date with no time counts for its venue until its day ends, as in every list", async () => {
  const db = memoryDb();
  list(db, "yesterday", { timeKind: "date-only", startsAt: "2026-09-25T18:30:00.000Z" });
  list(db, "today", { timeKind: "date-only", startsAt: "2026-09-26T18:30:00.000Z" });
  list(db, "gone", { startsAt: hours(-1) });
  expect(await ids(await get(db, "/api/events"))).toEqual(["today"]);
  expect(await get(db, "/tools/list_venues").json()).toMatchObject({ count: 1, venues: [{ id: "venue-today", upcoming_count: 1 }] });
});

test("the JSON has no indentation, which a phone would unpack and parse for nothing", async () => {
  const db = memoryDb();
  list(db, "next", { startsAt: hours(3) });
  const text = await get(db, "/api/events").text();
  expect(text).toBe(JSON.stringify(JSON.parse(text)));
});

describe("a list from a day gone by", () => {
  test("starts today: an old link and the weekend page on a Sunday show nothing that is over", async () => {
    const db = memoryDb();
    list(db, "friday", { startsAt: "2026-09-25T13:30:00.000Z" });
    list(db, "saturday", { startsAt: "2026-09-26T13:30:00.000Z" });
    list(db, "sunday", { startsAt: "2026-09-27T13:30:00.000Z" });
    for (const path of ["/api/events?from=2026-09-01", "/tools/whats_on_this_weekend"])
      expect({ path, ids: await ids(await get(db, path)) }).toEqual({ path, ids: ["sunday"] });
    for (const path of ["/?from=2026-09-01&to=2026-09-30", "/this-weekend", "/c/comedy/this-weekend", "/events.ics?from=2026-09-01"]) {
      const text = await get(db, path).text();
      expect({ path, shown: ["friday", "saturday", "sunday"].filter((id) => text.includes(`Title ${id}`)) }).toEqual({
        path,
        shown: ["sunday"],
      });
    }
    // The number beside the category is the number of events listed.
    expect(await get(db, "/this-weekend").text()).toMatch(/comedy[^<]*\(1\)/i);
    expect(await ids(await get(db, "/api/events?from=2026-09-01&to=2026-09-26"))).toEqual([]);
    const map = (await get(db, "/api/map?from=2026-09-01&to=2026-09-30").json()) as MapCollection;
    expect(map.features.flatMap((f) => f.properties.events.map((event) => event.id))).toEqual(["sunday"]);
  });
});

test("a show whose first slot has gone shows the evening one, on the day's page and the map", async () => {
  const db = memoryDb();
  list(db, "early", { startsAt: hours(-3) });
  list(db, "evening", { startsAt: hours(2) });
  db.exec("UPDATE listing SET src_event_id = 'one-show', src_slot_id = event_id");
  const today = await get(db, "/today").text();
  expect(["early", "evening"].filter((id) => today.includes(`Title ${id}`))).toEqual(["evening"]);
  const map = (await get(db, "/api/map?from=2026-09-27&to=2026-09-27").json()) as MapCollection;
  expect(map.features.flatMap((f) => f.properties.events.map((event) => event.id))).toEqual(["evening"]);
});

test("a host with nothing to come keeps its page, which says so", async () => {
  const db = memoryDb();
  list(db, "over", { startsAt: hours(-48), organiser: "Board Room Club" });
  const page = await get(db, "/o/board-room-club").text();
  expect(page).toContain("No upcoming dates posted yet.");
  expect(page).not.toContain("Title over");
});

describe("a booking link", () => {
  test("still leads out once the event is over, and is not counted: a host does not pay for that tap", async () => {
    const t = await testApp({ start: NOW.toISOString() });
    list(t.db, "over", { startsAt: hours(-5), endsAt: hours(-1) });
    list(t.db, "on", { startsAt: hours(-1), endsAt: hours(1) });
    const me = await memberSession(t, 0);
    for (const id of ["over", "on"]) {
      const request = new Request(`http://localhost/go/${id}`, { headers: { "user-agent": "Mozilla/5.0 Chrome/141.0.0.0" } });
      expect(outboundRedirect(t.app, request, null).status).toBe(302);
      expect((await t.call("POST", `/events/${id}/click`, { token: me.token, body: {} })).status).toBe(204);
    }
    expect(t.db.query("SELECT event_id AS id, channel FROM outbound_click ORDER BY channel").all()).toEqual([
      { id: "on", channel: "app" },
      { id: "on", channel: "web" },
    ]);
  });
});

describe("the admin", () => {
  test("counts a host's and a rule's events still to come, and keeps reels of shows that are over off the feed", async () => {
    const db = memoryDb();
    for (const [id, startsAt] of [
      ["over", hours(-48)],
      ["next", hours(48)],
    ] as const)
      list(db, id, { startsAt, organiser: "Board Room Club" });
    const organiserId = resolveOrganiserId(db, "Board Room Club", hours(0)) as string;
    const seriesId = createSeries(db, { organiserId, title: "Game night", ruleText: null, defaultVenueId: null }, hours(0));
    db.query("UPDATE event SET series_id = ?").run(seriesId);
    addReel(db, "over", "OVER123", NOW);
    addReel(db, "next", "NEXT123", NOW);
    const context: AdminContext = {
      read: db,
      write: db,
      agentRunsDir: "/nonexistent",
      token: "t",
      now: () => NOW,
      startRun: () => ({ runId: "r", logPath: "x" }),
    };
    const call = (method: string, path: string, body?: unknown) =>
      apiResponse(
        context,
        new Request(`http://127.0.0.1:3001${path}`, {
          method,
          headers: { authorization: "Bearer t", "content-type": "application/json" },
          body: body === undefined ? undefined : JSON.stringify(body),
        }),
      );
    expect(await (await call("GET", "/api/organisers")).json()).toMatchObject({
      organisers: [{ upcomingEvents: 1 }],
      series: [{ upcomingEvents: 1 }],
    });
    expect(countMuted(db, "category", "comedy", NOW)).toBe(1);
    const { reels } = (await (await call("GET", "/api/reels")).json()) as { reels: { shortcode: string; onFeed: boolean }[] };
    expect(Object.fromEntries(reels.map((reel) => [reel.shortcode, reel.onFeed]))).toEqual({ OVER123: false, NEXT123: true });
    expect((await call("POST", "/api/reels", { eventId: "over", link: "LATE123" })).status).toBe(409);
    // Last, since a muted event is not listed.
    expect(await (await call("POST", "/api/mutes", { field: "category", value: "comedy" })).json()).toMatchObject({ hides: 1 });
    expect(await (await call("GET", "/api/mutes")).json()).toMatchObject({ mutes: [{ hides: 1 }] });
  });
});
