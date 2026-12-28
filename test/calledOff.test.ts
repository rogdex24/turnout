import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { eventDetailSchema } from "@turnout/contract/events";
import { getEvent } from "../src/admin/api.js";
import { hiddenReasons } from "../src/admin/reasons.js";
import { apiResponse } from "../src/admin/server.js";
import { addMuteRule } from "../src/curation/mute.js";
import { runSync } from "../src/ingestion/sync.js";
import { siteResponse } from "../src/web/index.js";
import { item } from "./adminHelpers.js";
import { seedMember } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

const NOW = new Date("2026-09-08T12:00:00.000Z");
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const SHOW = { title: "Standup Night", venueName: "Phoenix Arena" };

const idOf = (db: Database, source: string) =>
  (db.query("SELECT event_id AS id FROM listing WHERE src_event_id = ?").get(source) as { id: string }).id;
const states = (db: Database) => db.query("SELECT state FROM event ORDER BY id").all();
const sync = (db: Database, fetchedBySource: Parameters<typeof runSync>[0]["fetchedBySource"], hours: number) =>
  runSync({ db, fetchedBySource, now: () => later(hours) });

const admin = (db: Database, path: string, body?: unknown, now = NOW) =>
  apiResponse(
    { read: db, write: db, agentRunsDir: "/nonexistent", now: () => now, startRun: () => ({ runId: "r", logPath: "x" }) },
    new Request(`http://127.0.0.1:3001${path}`, {
      method: body === undefined ? "POST" : "PUT",
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
const get = (db: Database, path: string) => siteResponse(db, new Request(`http://localhost${path}`), () => NOW);

async function calledOff() {
  const db = memoryDb();
  await sync(db, { luma: [item("a", SHOW), item("other", { title: "Pottery for two", venueName: "Clay Studio" })] }, 0);
  const id = idOf(db, "a");
  expect((await admin(db, `/api/events/${id}/call-off`)).status).toBe(200);
  return { db, id };
}

describe("sync leaves an event that was called off alone", () => {
  test("while its site still lists it, at a new time too, until it is undone", async () => {
    const { db, id } = await calledOff();
    await sync(
      db,
      {
        luma: [
          item("a", { ...SHOW, startsAt: "2026-09-14T13:30:00.000Z" }),
          item("other", { title: "Pottery for two", venueName: "Clay Studio" }),
        ],
      },
      1,
    );
    expect(db.query("SELECT state, starts_at FROM event WHERE id = ?").get(id)).toEqual({
      state: "cancelled",
      starts_at: "2026-09-13T13:30:00.000Z",
    });
    expect(states(db)).toHaveLength(2);
    expect((await admin(db, `/api/events/${id}/call-off-undo`)).status).toBe(200);
    await sync(db, { luma: [item("a", { ...SHOW, startsAt: "2026-09-14T13:30:00.000Z" })] }, 2);
    expect(db.query("SELECT state, starts_at FROM event WHERE id = ?").get(id)).toEqual({
      state: "active",
      starts_at: "2026-09-14T13:30:00.000Z",
    });
  });

  test("when its site drops it, and when another site lists it: no new event, and the page keeps its facts", async () => {
    const { db, id } = await calledOff();
    for (const hour of [1, 2, 3]) await sync(db, { luma: [item("other", { title: "Pottery for two", venueName: "Clay Studio" })] }, hour);
    expect(db.query("SELECT state, venue_name, source FROM event_summary WHERE id = ?").get(id)).toEqual({
      state: "cancelled",
      venue_name: "Phoenix Arena",
      source: "luma",
    });
    await sync(db, { communitie: [item("b", SHOW)] }, 4);
    expect(idOf(db, "b")).toBe(id);
    expect(states(db)).toHaveLength(2);
    expect(db.query("SELECT COUNT(*) AS n FROM listing WHERE event_id = ? AND is_primary = 1").get(id)).toEqual({ n: 1 });
    expect(db.query("SELECT state FROM event WHERE id = ?").get(id)).toEqual({ state: "cancelled" });
  });

  test("when two sites move apart, both stay with it", async () => {
    const db = memoryDb();
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", SHOW)] }, 0);
    const id = idOf(db, "a");
    expect(idOf(db, "b")).toBe(id);
    await admin(db, `/api/events/${id}/call-off`);
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", { ...SHOW, startsAt: "2026-09-13T17:30:00.000Z" })] }, 1);
    expect(states(db)).toEqual([{ state: "cancelled" }]);
    expect(idOf(db, "b")).toBe(id);
  });
});

describe("what the public sees", () => {
  test("its own page says so, and it is in no list, feed, search, map or sitemap", async () => {
    const { db, id } = await calledOff();
    const page = await get(db, `/e/${id}`).text();
    expect(page).toContain("Called off. This event is not happening.");
    expect(page).toContain("https://schema.org/EventCancelled");
    for (const gone of ['"offers"', "/go/", ".ics", "/map?event", "View source", "Getting home", "Member reviews"])
      expect(page).not.toContain(gone);
    for (const path of [
      "/",
      "/api/events?limit=100",
      "/api/events?q=standup",
      "/events.ics",
      "/sitemap.xml",
      "/api/map",
      "/map",
      "/tools/search_events",
    ]) {
      const body = await get(db, path).text();
      expect({ path, found: body.includes(id) || body.includes("Standup Night") }).toEqual({ path, found: false });
    }
    expect(get(db, `/e/${id}.ics`).status).toBe(404);
  });

  test("the API answers it only to a caller that asks for it, so an older app keeps its 404", async () => {
    const { db, id } = await calledOff();
    expect(get(db, `/api/events/${id}`).status).toBe(404);
    const off = eventDetailSchema.parse(await get(db, `/api/events/${id}?called_off=1`).json());
    expect(off).toMatchObject({ id, status: "called_off", venue: { name: "Phoenix Arena" }, source: { name: "luma" } });
    expect(eventDetailSchema.parse(await get(db, `/api/events/a?called_off=1`).json()).id).toBe(id);
    const on = eventDetailSchema.parse(await get(db, `/api/events/${idOf(db, "other")}?called_off=1`).json());
    expect(on.status).toBeUndefined();
    // Hidden on purpose stays hidden.
    addMuteRule(db, "title", "standup");
    expect(get(db, `/api/events/${id}?called_off=1`).status).toBe(404);
    expect(get(db, `/e/${id}`).status).toBe(404);
  });

  test("when a site last printed it, and nothing for one added by hand", async () => {
    const db = memoryDb();
    await sync(db, { luma: [item("a", SHOW)] }, 0);
    await sync(db, { district: [item("c", { title: "Another thing", venueName: "Clay Studio" })] }, 30);
    const read = async (id: string) => eventDetailSchema.parse(await get(db, `/api/events/${id}`).json()).checked_at;
    expect(await read(idOf(db, "a"))).toBe(later(0).toISOString());
    db.exec("UPDATE listing SET source_id = (SELECT id FROM source WHERE key = 'manual') WHERE src_event_id = 'a'");
    expect(await read(idOf(db, "a"))).toBeNull();
  });
});

describe("the admin", () => {
  test("says how many will hear, why it is hidden, and takes it back", async () => {
    const db = memoryDb();
    await sync(db, { luma: [item("a", SHOW)] }, 0);
    const id = idOf(db, "a");
    const memberId = seedMember(db, NOW);
    db.query("INSERT INTO event_save (member_id, event_id, created_at) VALUES (?, ?, '2026-09-01T00:00:00.000Z')").run(memberId, id);
    expect(getEvent(db, id, NOW)).toMatchObject({ toTell: 1, listed: true });
    expect(await (await admin(db, `/api/events/${id}/call-off`)).json()).toEqual({ members: 1 });
    expect(hiddenReasons(db, id)).toEqual(["called off by the operator"]);
    expect((await admin(db, `/api/events/${id}/call-off`)).status).toBe(409);
    expect((await admin(db, `/api/events/${id}/call-off-undo`)).status).toBe(200);
    expect((await admin(db, `/api/events/${id}/call-off-undo`)).status).toBe(409);
    expect((await admin(db, "/api/events/nope/call-off")).status).toBe(404);
    expect(getEvent(db, id, new Date("2026-09-20T00:00:00.000Z")).toTell).toBeNull();
    expect((await admin(db, `/api/events/${id}/call-off`, undefined, new Date("2026-09-20T00:00:00.000Z"))).status).toBe(409);
    expect(db.query("SELECT action, subject_kind, subject_id FROM operator_action ORDER BY id").all()).toEqual([
      { action: "event_call_off", subject_kind: "event", subject_id: id },
      { action: "event_call_off_undo", subject_kind: "event", subject_id: id },
    ]);
  });
});
