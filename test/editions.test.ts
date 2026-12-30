import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { currentEditionsSchema, type Edition, editionSchema, editionTitle } from "@turnout/contract/editions";
import { apiResponse } from "../src/admin/server.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { addMuteRule } from "../src/curation/mute.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { siteResponse } from "../src/web/index.js";
import { memoryDb } from "./helpers.js";

/** Thursday 8 October 2026, 5:30 pm in India. */
const THURSDAY = new Date("2026-10-08T12:00:00.000Z");
const FRIDAY = "2026-10-09";
const SUNDAY = "2026-10-11";
const ISO = "2026-10-01T00:00:00.000Z";

const send = (db: Database, method: string, path: string, body?: unknown, now = THURSDAY) =>
  apiResponse(
    { read: db, write: db, agentRunsDir: "/nonexistent", now: () => now, startRun: () => ({ runId: "r", logPath: "x" }) },
    new Request(`http://127.0.0.1:3001${path}`, {
      method,
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    }),
  );
const site = (db: Database, path: string, now = THURSDAY) => siteResponse(db, new Request(`http://localhost${path}`), () => now);
const current = async (db: Database, now = THURSDAY) =>
  currentEditionsSchema.parse(await site(db, "/api/editions/current", now).json()).editions;

/** Six listed events: `fri`, `sat1` to `sat3` and `sun` on the weekend, and `next` a week later. */
function filled(): Database {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Test Hall", area: "madhapur", nowIso: ISO });
  for (const [id, startsAt] of [
    ["fri", "2026-10-09T13:30:00.000Z"],
    ["sat1", "2026-10-10T06:30:00.000Z"],
    ["sat2", "2026-10-10T10:30:00.000Z"],
    ["sat3", "2026-10-10T14:30:00.000Z"],
    ["sun", "2026-10-11T12:30:00.000Z"],
    ["next", "2026-10-17T12:30:00.000Z"],
  ] as const) {
    putEvent(db, { id, title: `Event ${id}`, startsAt, venueId, venueName: "Test Hall", at: ISO });
  }
  return db;
}

const WEEKLY = { kind: "weekly", title: "", firstDay: FRIDAY, lastDay: SUNDAY };
const pick = (eventId: string) => ({ eventId, line: `Why ${eventId} suits one` });
const content = (ids: string[], change: object = {}) => ({
  title: "",
  intro: "",
  firstDay: FRIDAY,
  lastDay: SUNDAY,
  items: ids.map(pick),
  ...change,
});

async function draft(db: Database, ids: string[], make: object = WEEKLY, change: object = {}): Promise<string> {
  const made = await send(db, "POST", "/api/editions", make);
  expect(made.status).toBe(201);
  const { id } = (await made.json()) as { id: string };
  const saved = await send(db, "PUT", `/api/editions/${id}`, content(ids, change));
  expect([saved.status, await saved.text()]).toEqual([200, JSON.stringify({ id })]);
  return id;
}

async function published(db: Database, ids: string[], make?: object, change?: object, now = THURSDAY): Promise<string> {
  const id = await draft(db, ids, make, change);
  expect((await send(db, "POST", `/api/editions/${id}/publish`, undefined, now)).status).toBe(200);
  return id;
}

const eventIds = (edition: Edition | undefined) => edition?.items.map((item) => item.event.id);

describe("the title of a weekly edition", () => {
  const weekend = { title: null, first_day: FRIDAY, last_day: SUNDAY };
  test("counts what is shown and names the weekend only when it is one", () => {
    expect(editionTitle(weekend, 5)).toBe("Five for the weekend");
    expect(editionTitle(weekend, 4)).toBe("Four for the weekend");
    expect(editionTitle(weekend, 0)).toBe("Picks for the weekend");
    expect(editionTitle({ ...weekend, first_day: "2026-10-05" }, 5)).toBe("Five for the week");
    expect(editionTitle({ ...weekend, title: "Lights in October" }, 5)).toBe("Lights in October");
  });
});

describe("the public editions", () => {
  test("a published edition has its events in the picked order with their lines", async () => {
    const db = filled();
    await published(db, ["sun", "fri", "sat2"], WEEKLY, { intro: "Three small rooms." });
    const [edition] = await current(db);
    expect(edition).toMatchObject({
      slug: "weekend-2026-10-09",
      url: "http://localhost/picks/weekend-2026-10-09",
      kind: "weekly",
      title: null,
      intro: "Three small rooms.",
      first_day: FRIDAY,
      last_day: SUNDAY,
      picked: 3,
    });
    expect(edition?.items.map((item) => [item.event.id, item.line])).toEqual([
      ["sun", "Why sun suits one"],
      ["fri", "Why fri suits one"],
      ["sat2", "Why sat2 suits one"],
    ]);
    const one = await site(db, "/api/editions/weekend-2026-10-09").json();
    expect(editionSchema.parse(one)).toEqual(edition as Edition);
  });

  test("a draft, an unknown address and a word that is a route are all not found", async () => {
    const db = filled();
    await draft(db, ["fri", "sat1", "sat2"]);
    expect(await current(db)).toEqual([]);
    for (const slug of ["weekend-2026-10-09", "nope"]) {
      const response = site(db, `/api/editions/${slug}`);
      expect(response.status).toBe(404);
      expect(await response.json()).toEqual({ error: "not_found" });
      expect(site(db, `/picks/${slug}`).status).toBe(404);
    }
  });

  test("a muted, a taken down and a started event drop out, and so does one moved past the weekend", async () => {
    const db = filled();
    await published(db, ["fri", "sat1", "sat2", "sat3", "sun"]);
    expect(eventIds((await current(db))[0])).toEqual(["fri", "sat1", "sat2", "sat3", "sun"]);
    addMuteRule(db, "title", "Event sat1");
    db.exec("UPDATE event SET state = 'delisted' WHERE id = 'sat2'");
    db.exec("UPDATE event SET starts_at = '2026-10-17T12:30:00.000Z' WHERE id = 'sun'");
    expect(eventIds((await current(db))[0])).toEqual(["fri", "sat3"]);
    const saturday = new Date("2026-10-10T08:00:00.000Z");
    expect(eventIds((await current(db, saturday))[0])).toEqual(["sat3"]);
    expect((await current(db, saturday))[0]?.picked).toBe(5);
    const after = new Date("2026-10-10T15:00:00.000Z");
    expect(await current(db, after)).toEqual([]);
    expect(editionSchema.parse(await site(db, "/api/editions/weekend-2026-10-09", after).json()).items).toEqual([]);
  });

  test("the admin says an item is shown exactly when the public sees it", async () => {
    const db = filled();
    await published(db, ["fri", "sat1", "sat2", "sun"]);
    addMuteRule(db, "title", "Event sat2");
    for (const at of ["2026-10-08T12:00:00.000Z", "2026-10-09T13:30:00.000Z", "2026-10-10T07:00:00.000Z", "2026-10-11T18:29:00.000Z"]) {
      const now = new Date(at);
      const listed = (await (await send(db, "GET", "/api/editions", undefined, now)).json()) as {
        editions: { items: { eventId: string; leftOut: string | null }[] }[];
      };
      const shown = listed.editions[0]?.items.filter((item) => item.leftOut === null).map((item) => item.eventId);
      const seen = editionSchema.parse(await site(db, "/api/editions/weekend-2026-10-09", now).json());
      expect({ at, shown }).toEqual({ at, shown: eventIds(seen) });
    }
  });

  test("a pick that was merged into another event is that one, once, with its line and place, and the admin agrees", async () => {
    const db = filled();
    const id = await published(db, ["fri", "sat1", "sat2", "sun"]);
    const merge = (from: string, into: string) =>
      db.query("UPDATE event SET state = 'delisted', merged_into = ? WHERE id = ?").run(into, from);
    const shown = async () => {
      const { editions } = (await (await send(db, "GET", "/api/editions")).json()) as {
        editions: { items: { eventId: string; line: string; leftOut: string | null }[] }[];
      };
      const admin = editions[0]?.items ?? [];
      const seen = (await current(db))[0]?.items.map(({ event, line }) => [event.id, line]);
      expect(admin.filter((item) => item.leftOut === null).map((item) => [item.eventId, item.line])).toEqual(seen ?? []);
      return { seen, leftOut: admin.filter((item) => item.leftOut !== null).map((item) => [item.eventId, item.leftOut]) };
    };
    merge("sat1", "sat3");
    const rest = [
      ["fri", "Why fri suits one"],
      ["sat3", "Why sat1 suits one"],
      ["sat2", "Why sat2 suits one"],
    ];
    expect((await shown()).seen).toEqual([...rest, ["sun", "Why sun suits one"]]);
    // A page that was open since before still saves by the old id.
    expect((await send(db, "PUT", `/api/editions/${id}`, content(["fri", "sat1", "sat2", "sun"]))).status).toBe(200);
    // The other one was picked too: it keeps its own line and place.
    merge("fri", "sun");
    expect((await shown()).seen).toEqual([...rest.slice(1), ["sun", "Why sun suits one"]]);
    // A page that was open since before sends both, and the save follows the same rule. An id sent twice is still refused.
    const put = async (ids: string[]) => (await send(db, "PUT", `/api/editions/${id}`, content(ids))).status;
    expect(await put(["fri", "fri", "sat1", "sat2"])).toBe(400);
    expect(await put(["fri", "sat1", "sat2", "sun"])).toBe(200);
    expect((await shown()).seen).toEqual([
      ["sat3", "Why sat1 suits one"],
      ["sat2", "Why sat2 suits one"],
      ["sun", "Why sun suits one"],
    ]);
    // The other one is outside the edition's days.
    merge("sat2", "next");
    expect(await shown()).toEqual({
      seen: [
        ["sat3", "Why sat1 suits one"],
        ["sun", "Why sun suits one"],
      ],
      leftOut: [["next", "outside the dates"]],
    });
  });

  test("the soonest weekly edition is the current one, also when next week's is out already", async () => {
    const db = filled();
    const venueId = resolveVenueId(db, { name: "Test Hall", area: "madhapur", nowIso: ISO });
    for (const [id, startsAt] of [
      ["next2", "2026-10-17T14:30:00.000Z"],
      ["next3", "2026-10-18T12:30:00.000Z"],
    ] as const) {
      putEvent(db, { id, title: `Event ${id}`, startsAt, venueId, venueName: "Test Hall", at: ISO });
    }
    await published(db, ["fri", "sat1", "sun"]);
    const nextWeek = { firstDay: "2026-10-16", lastDay: "2026-10-18" };
    const friday = new Date("2026-10-09T06:00:00.000Z");
    await published(db, ["next", "next2", "next3"], { ...WEEKLY, ...nextWeek }, nextWeek, friday);
    expect((await current(db, friday)).map((edition) => edition.slug)).toEqual(["weekend-2026-10-09", "weekend-2026-10-16"]);
    expect(site(db, "/picks", friday).headers.get("location")).toBe("/picks/weekend-2026-10-09");
    const monday = new Date("2026-10-12T06:00:00.000Z");
    expect(site(db, "/picks", monday).headers.get("location")).toBe("/picks/weekend-2026-10-16");
  });

  test("weekly comes first, then the newest, and three at most", async () => {
    const db = filled();
    const collection = (title: string) => ({ kind: "collection", title, firstDay: FRIDAY, lastDay: "2026-10-18" });
    const later = (minutes: number) => new Date(THURSDAY.getTime() + minutes * 60_000);
    for (const [index, title] of ["One", "Two", "Three"].entries()) {
      await published(db, ["fri", "sat1", "next"], collection(title), { title, lastDay: "2026-10-18" }, later(index));
    }
    await published(db, ["fri", "sat1", "sat2"], WEEKLY, {}, later(-10));
    expect((await current(db, later(5))).map((edition) => edition.slug)).toEqual(["weekend-2026-10-09", "three", "two"]);
  });
});

describe("the operator's side", () => {
  test("publishing needs three events that are listed and still to come", async () => {
    const db = filled();
    const id = await draft(db, ["fri", "sat1", "sat2"]);
    addMuteRule(db, "title", "Event sat1");
    const refused = await send(db, "POST", `/api/editions/${id}/publish`);
    expect(refused.status).toBe(409);
    expect(((await refused.json()) as { error: string }).error).toContain("2 of its events");
    expect(await current(db)).toEqual([]);
  });

  test("refuses an event outside the dates, one not listed, one twice, too many, no line and a line too long", async () => {
    const db = filled();
    const id = await draft(db, []);
    db.exec("UPDATE event SET state = 'delisted' WHERE id = 'sun'");
    const put = async (body: object) => (await send(db, "PUT", `/api/editions/${id}`, body)).status;
    expect(await put(content(["next"]))).toBe(409);
    expect(await put(content(["sun"]))).toBe(409);
    expect(await put(content(["unknown"]))).toBe(404);
    expect(await put(content(["fri", "fri"]))).toBe(400);
    expect(await put(content(["a", "b", "c", "d", "e", "f"]))).toBe(400);
    expect(await put(content([], { items: [{ eventId: "fri", line: "  " }] }))).toBe(400);
    expect(await put(content([], { items: [{ eventId: "fri", line: "x".repeat(161) }] }))).toBe(400);
    expect(await put(content([], { title: "Mine" }))).toBe(400);
    expect(await put(content([], { lastDay: "2026-10-08" }))).toBe(400);
    expect(await put(content([], { lastDay: "2026-10-31" }))).toBe(400);
    expect(await put(content([], { firstDay: "2026-02-30" }))).toBe(400);
    expect(await put(content([], { extra: 1 }))).toBe(400);
    expect(db.query("SELECT COUNT(*) AS n FROM edition_item").get()).toEqual({ n: 0 });
  });

  test("the search says which events have only a date, and one of today can still be added", async () => {
    const db = filled();
    db.exec("UPDATE event SET time_kind = 'date-only', starts_at = '2026-10-08T18:30:00.000Z' WHERE id = 'fri'");
    const noon = new Date("2026-10-09T06:30:00.000Z");
    const found = await (await send(db, "GET", `/api/events?visibility=listed&from=${FRIDAY}&to=${FRIDAY}`, undefined, noon)).json();
    expect(found).toMatchObject({ events: [{ id: "fri", timeKind: "date-only" }] });
    const id = await draft(db, []);
    expect((await send(db, "PUT", `/api/editions/${id}`, content(["fri"]), noon)).status).toBe(200);
  });

  test("a line on a published edition can be corrected after an event started, but it keeps three", async () => {
    const db = filled();
    const id = await published(db, ["fri", "sat1", "sat2"]);
    const saturday = new Date("2026-10-10T08:00:00.000Z");
    const fixed = content(["fri", "sat1", "sat2"]);
    fixed.items[2] = { eventId: "sat2", line: "A clearer line" };
    expect((await send(db, "PUT", `/api/editions/${id}`, fixed, saturday)).status).toBe(200);
    expect((await current(db, saturday))[0]?.items.map((item) => item.line)).toEqual(["A clearer line"]);
    expect((await send(db, "PUT", `/api/editions/${id}`, content(["fri", "sat2"]), saturday)).status).toBe(409);
  });

  test("new days that leave a published edition none of its events are refused, and a draft may move freely", async () => {
    const db = filled();
    const id = await published(db, ["fri", "sat1", "sat2"]);
    const move = async (firstDay: string, lastDay: string) =>
      (await send(db, "PUT", `/api/editions/${id}`, content(["fri", "sat1", "sat2"], { firstDay, lastDay }))).status;
    expect(await move("2026-10-16", "2026-10-18")).toBe(409);
    expect(await move("2026-10-10", SUNDAY)).toBe(200);
    await send(db, "POST", `/api/editions/${id}/unpublish`);
    expect(await move("2026-10-16", "2026-10-18")).toBe(200);
  });

  test("a second edition for the same days gets an address of its own, and a title without Latin letters is refused", async () => {
    const db = filled();
    await draft(db, []);
    await draft(db, []);
    expect(db.query("SELECT slug FROM edition ORDER BY slug").all()).toEqual([
      { slug: "weekend-2026-10-09" },
      { slug: "weekend-2026-10-09-2" },
    ]);
    const make = (title: string) => send(db, "POST", "/api/editions", { ...WEEKLY, kind: "collection", title });
    expect((await make("!!!")).status).toBe(400);
    expect((await make("")).status).toBe(400);
    expect((await make("Current")).status).toBe(201);
    expect(db.query("SELECT slug FROM edition WHERE title = 'Current'").get()).toEqual({ slug: "current-2" });
  });

  test("unpublishing hides it, only a draft is deleted, and every write leaves a row", async () => {
    const db = filled();
    const id = await published(db, ["fri", "sat1", "sat2"]);
    expect((await send(db, "DELETE", `/api/editions/${id}`)).status).toBe(409);
    expect((await send(db, "POST", `/api/editions/${id}/unpublish`)).status).toBe(200);
    expect(site(db, "/picks/weekend-2026-10-09").status).toBe(404);
    expect((await send(db, "DELETE", `/api/editions/${id}`)).status).toBe(204);
    expect((await send(db, "DELETE", `/api/editions/${id}`)).status).toBe(404);
    expect(db.query("SELECT COUNT(*) AS n FROM edition_item").get()).toEqual({ n: 0 });
    expect(db.query("SELECT action FROM operator_action WHERE subject_kind = 'edition' AND subject_id = ? ORDER BY id").all(id)).toEqual(
      ["create", "save", "publish", "unpublish", "delete"].map((verb) => ({ action: `edition_${verb}` })),
    );
  });
});

describe("the picks pages", () => {
  test("the page has the lines, links to each event and the tags a chat reads", async () => {
    const db = filled();
    db.exec("UPDATE event SET image_url = 'https://example.org/poster.jpg' WHERE id = 'sat1'");
    await published(db, ["fri", "sat1", "sat2"], WEEKLY, { intro: 'Rooms "with" <chairs>' });
    const html = await site(db, "/picks/weekend-2026-10-09").text();
    expect(html).toContain("<h1>Three for the weekend</h1>");
    expect(html).toContain("Why sat1 suits one");
    for (const { event } of (await current(db))[0]?.items ?? []) expect(html).toContain(`href="${new URL(event.url).pathname}"`);
    expect(html).toContain('<meta property="og:title" content="Three for the weekend"/>');
    expect(html).toContain("&quot;with&quot; &lt;chairs&gt;");
    expect(html).toContain('<meta property="og:url" content="http://localhost/picks/weekend-2026-10-09"/>');
    expect(html).toContain('<meta property="og:image" content="https://example.org/poster.jpg"/>');
    expect(await site(db, "/sitemap.xml").text()).toContain("/picks/weekend-2026-10-09</loc>");
  });

  test("/picks goes to the current edition, and says so when there is none", async () => {
    const db = filled();
    expect(await site(db, "/picks").text()).toContain("There are no picks right now.");
    await published(db, ["fri", "sat1", "sat2"]);
    const response = site(db, "/picks");
    expect([response.status, response.headers.get("location")]).toEqual([302, "/picks/weekend-2026-10-09"]);
  });

  test("an edition that is over keeps its page and says so", async () => {
    const db = filled();
    await published(db, ["fri", "sat1", "sat2"]);
    const monday = new Date("2026-10-12T06:00:00.000Z");
    const response = site(db, "/picks/weekend-2026-10-09", monday);
    expect(response.status).toBe(200);
    expect(await response.text()).toContain("This edition is over.");
    expect(site(db, "/picks", monday).status).toBe(200);
    expect(await site(db, "/sitemap.xml", monday).text()).not.toContain("/picks/");
  });
});
