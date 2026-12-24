import { expect, test } from "bun:test";
import { resolveOrganiserId } from "../src/catalog/organiser.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { addMuteRule } from "../src/curation/mute.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { siteResponse } from "../src/web/index.js";
import type { MapCollection } from "../src/web/map/types.js";
import { memoryDb } from "./helpers.js";

const NOW = new Date("2026-10-10T06:00:00Z");
const at = (days: number) => new Date(NOW.getTime() + days * 86_400_000).toISOString();

function seed() {
  const db = memoryDb();
  const exact = resolveVenueId(db, { name: "Exact Hall", area: "other", latitude: 17.4165, longitude: 78.4392 })!;
  const rough = resolveVenueId(db, { name: "Rough Hall", area: "gachibowli" })!;
  const nowhere = resolveVenueId(db, { name: "Nowhere Hall", area: "other" })!;
  const add = (id: string, venueId: string, venueName: string, startsAt: string, opts: { state?: "delisted"; run?: string } = {}) =>
    putEvent(db, {
      id,
      sourceEventId: opts.run ?? id,
      slotId: `slot-${id}`,
      title: `Title ${id}`,
      startsAt,
      venueId,
      venueName,
      category: "comedy",
      url: "u",
      state: opts.state,
      at: at(0),
    });
  add("a", exact, "Exact Hall", at(1));
  add("b", rough, "Rough Hall", at(2));
  add("run1", exact, "Exact Hall", at(2), { run: "run" });
  add("run2", exact, "Exact Hall", at(3), { run: "run" });
  add("lost", nowhere, "Nowhere Hall", at(1));
  add("late", exact, "Exact Hall", at(20));
  add("gone", exact, "Exact Hall", at(1), { state: "delisted" });
  add("muted", exact, "Exact Hall", at(1), { run: "muted" });
  db.prepare("UPDATE event SET title = 'Muted show' WHERE id = 'muted'").run();
  addMuteRule(db, "title", "Muted show");
  return db;
}

const get = async (db: ReturnType<typeof memoryDb>, path = "/api/map") =>
  (await siteResponse(db, new Request(`http://localhost${path}`), () => NOW).json()) as MapCollection;

test("the map lists venues with listed events in the window and flags approximate ones", async () => {
  const db = seed();
  const map = await get(db);
  const byName = Object.fromEntries(map.features.map((f) => [f.properties.name, f]));
  expect(Object.keys(byName).sort()).toEqual(["Exact Hall", "Rough Hall"]);
  expect(byName["Exact Hall"]!.properties.precision).toBe("exact");
  expect(byName["Exact Hall"]!.geometry.coordinates).toEqual([78.4392, 17.4165]);
  expect(byName["Rough Hall"]!.properties.precision).toBe("approximate");
  expect(byName["Rough Hall"]!.properties.area).toBe("gachibowli");
  db.close();
});

test("each event carries the tag ids decided at ingest, for the newcomer and activity filters", async () => {
  const db = seed();
  db.prepare("INSERT INTO event_tag (event_id, tag_id) VALUES ('a', 'audience:solo-friendly'), ('a', 'activity:quiz')").run();
  const events = (await get(db)).features.flatMap((f) => f.properties.events);
  expect(events.find((e) => e.id === "a")!.tags.sort()).toEqual(["activity:quiz", "audience:solo-friendly"]);
  expect(events.find((e) => e.id === "b")!.tags).toEqual([]);
  db.close();
});

test("an event names its host, as the site and the API do, never the name its listing printed", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Exact Hall", area: "other", latitude: 17.4165, longitude: 78.4392 })!;
  const add = (id: string, organiser: string, days: number) =>
    putEvent(db, {
      id,
      title: `Title ${id}`,
      venueId,
      venueName: "Exact Hall",
      category: "comedy",
      startsAt: at(days),
      at: at(0),
      organiser,
    });
  add("own", "BOARD ROOM CLUB PVT LTD", 1);
  add("other", "Board Room", 2);
  add("copied", "An account that lists other people's events", 3);
  // The operator names the host, gives it both of its events, and takes the third off the account that is not one.
  const host = resolveOrganiserId(db, "Board Room Club", at(0));
  db.query("UPDATE event SET organiser_id = ? WHERE id IN ('own', 'other')").run(host);
  db.query("UPDATE event SET organiser_id = NULL WHERE id = 'copied'").run();

  const map = await get(db);
  const events = map.features.flatMap((f) => f.properties.events);
  expect(Object.fromEntries(events.map((event) => [event.id, event.organiser]))).toEqual({
    own: "Board Room Club",
    other: "Board Room Club",
    copied: null,
  });
  expect(map.organisers).toEqual({ "Board Room Club": { events: 2, sources: 1 } });
  db.close();
});

test("muted, delisted and out-of-window events never appear", async () => {
  const db = seed();
  const ids = (await get(db)).features.flatMap((f) => f.properties.events.map((e) => e.id));
  expect(ids.sort()).toEqual(["a", "b", "run1"]);
  const wide = (await get(db, "/api/map?from=2026-10-10&to=2026-11-30")).features.flatMap((f) => f.properties.events.map((e) => e.id));
  expect(wide).toContain("late");
  expect(wide).not.toContain("muted");
  db.close();
});

test("a multi-date run collapses to its first date and the response counts unplaced events", async () => {
  const db = seed();
  const map = await get(db);
  const exact = map.features.find((f) => f.properties.name === "Exact Hall")!;
  expect(exact.properties.events.find((e) => e.id === "run1")!.moreDates).toBe(1);
  expect(map.excludedNoLocation).toBe(1);
  db.close();
});

test("a bad date is a 400", async () => {
  const db = seed();
  const res = siteResponse(db, new Request("http://localhost/api/map?from=tomorrow"), () => NOW);
  expect(res.status).toBe(400);
  db.close();
});

test("a venue whose stored point is outside Hyderabad is left out, not shown", async () => {
  const db = seed();
  db.prepare("UPDATE venue SET lat = 12.97, lng = 77.59 WHERE name = 'Exact Hall'").run();
  const map = await get(db);
  expect(map.features.map((f) => f.properties.name)).toEqual(["Rough Hall"]);
  expect(map.excludedNoLocation).toBe(3);
  db.close();
});
