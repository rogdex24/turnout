import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { SEEDED_SOURCES } from "../src/ingestion/schema.js";
import { SOURCE_ADAPTERS } from "../src/ingestion/sources/registry.js";
import type { FetchedItem, SourceAdapter } from "../src/ingestion/sources/types.js";
import { runSync } from "../src/ingestion/sync.js";
import { memoryDb } from "./helpers.js";

const AT = "2026-09-08T12:00:00.000Z";

function item(id: string, title: string, startsAt = "2026-09-12T13:30:00.000Z"): FetchedItem {
  return {
    id,
    raw: { id },
    occurrences: [
      {
        sourceEventId: id,
        sourceSlotId: "s1",
        slug: id,
        title,
        description: null,
        timeKind: "timed",
        startsAt,
        endsAt: null,
        venueName: "Phoenix Arena",
        address: "Gachibowli, Hyderabad",
        latitude: null,
        longitude: null,
        categories: [],
        tags: [],
        priceMin: null,
        isFree: true,
        sourceUrl: `https://example.test/${id}`,
      },
    ],
  };
}

/** Two fake adapters whose output (or failure) each run sets, so a test can drop a listing from one source at a time. */
function sources() {
  const out: Record<string, FetchedItem[] | "fail"> = {};
  const adapter = (name: string): SourceAdapter => ({
    name,
    fetch: async () => {
      const items = out[name];
      if (items === "fail") throw new Error(`${name} is down`);
      return items ?? [];
    },
  });
  return { out, adapters: [adapter("communitie"), adapter("luma")] };
}

const eventState = (db: Database) =>
  db.prepare("SELECT id, state FROM event WHERE title = 'Jazz Night'").get() as { id: string; state: string };

test("every registry adapter has a seeded source row, so its terms were decided on purpose", () => {
  const seeded = new Set(SEEDED_SOURCES.map((s) => s.key));
  expect(SOURCE_ADAPTERS.map((a) => a.name).filter((name) => !seeded.has(name))).toEqual([]);
});

test("a restricted source cannot be enabled", () => {
  const db = memoryDb();
  expect(() => db.prepare("UPDATE source SET is_enabled = 1 WHERE key = 'bookmyshow'").run()).toThrow("CHECK");
  expect(() =>
    db.prepare("INSERT INTO source (id, key, kind, terms_state, is_enabled) VALUES ('x', 'new', 'api', 'restricted', 1)").run(),
  ).toThrow("CHECK");
  db.close();
});

test("an event has at most one primary listing", () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Jazz Night", startsAt: "2026-09-12T13:30:00.000Z", venueId, at: AT });
  // A copy of the primary listing under another source key, still marked primary for the same event.
  db.exec("CREATE TEMP TABLE copy AS SELECT * FROM listing; UPDATE copy SET id = 'l2', src_event_id = 'other'");
  const second = () => db.exec("INSERT INTO listing SELECT * FROM copy");
  expect(second).toThrow("UNIQUE");
  // A primary listing needs an event.
  expect(() => db.prepare("UPDATE listing SET event_id = NULL WHERE is_primary = 1").run()).toThrow("CHECK");
  db.close();
});

test("an event is delisted only when no live listing remains, and a failed run never counts", async () => {
  const db = memoryDb();
  const { out, adapters } = sources();
  // Every run is before the shows start: a miss after that is no strike.
  let hour = 0;
  const sync = () => {
    const at = new Date(Date.UTC(2026, 8, 8, hour++));
    return runSync({ db, adapters, now: () => at });
  };

  out.communitie = [item("c-jazz", "Jazz Night"), item("c-other", "Poetry Hour", "2026-09-13T13:30:00.000Z")];
  out.luma = [item("l-jazz", "Jazz Night"), item("l-other", "Startup Mixer", "2026-09-14T13:30:00.000Z")];
  await sync();
  const first = eventState(db);
  expect(first.state).toBe("active");
  expect(db.prepare("SELECT COUNT(*) AS n FROM listing WHERE event_id = ?").get(first.id)).toEqual({ n: 2 });

  // Communitie drops it for two runs: its listing is delisted, but luma still lists the show, so the event stays and keeps its id.
  out.communitie = [item("c-other", "Poetry Hour", "2026-09-13T13:30:00.000Z")];
  await sync();
  await sync();
  expect(db.prepare("SELECT state FROM listing WHERE src_event_id = 'c-jazz'").get()).toEqual({ state: "delisted" });
  expect(eventState(db)).toEqual({ id: first.id, state: "active" });
  expect(db.prepare("SELECT COUNT(*) AS n FROM listable_event WHERE id = ?").get(first.id)).toEqual({ n: 1 });

  // Luma fails for many runs: a failed run never counts as missing, so nothing of luma's is delisted.
  out.luma = "fail";
  for (let i = 0; i < 3; i++) await sync();
  expect(db.prepare("SELECT state, missed_runs FROM listing WHERE src_event_id = 'l-jazz'").get()).toEqual({
    state: "active",
    missed_runs: 0,
  });
  expect(eventState(db).state).toBe("active");

  // Luma answers without it for two runs: now no live listing remains, so the event is delisted.
  out.luma = [item("l-other", "Startup Mixer", "2026-09-14T13:30:00.000Z")];
  await sync();
  expect(eventState(db).state).toBe("active");
  await sync();
  expect(eventState(db)).toEqual({ id: first.id, state: "delisted" });
  expect(db.prepare("SELECT COUNT(*) AS n FROM listable_event WHERE id = ?").get(first.id)).toEqual({ n: 0 });

  // It comes back under the same id when a source lists it again.
  out.luma = [item("l-jazz", "Jazz Night"), item("l-other", "Startup Mixer", "2026-09-14T13:30:00.000Z")];
  await sync();
  expect(eventState(db)).toEqual({ id: first.id, state: "active" });
  db.close();
});

test("a source that drops an event once it has started says nothing about it: the event stays, on every later sync", async () => {
  const db = memoryDb();
  const { out, adapters } = sources();
  const sync = (at: string) => runSync({ db, adapters, now: () => new Date(at) });
  const others = [item("l-other", "Startup Mixer", "2026-10-30T13:30:00.000Z"), item("l-more", "Pub Quiz", "2026-10-31T13:30:00.000Z")];
  // A day with no time is stored at IST midnight, so its event starts when its day does.
  const expo = item("l-expo", "Craft Expo", "2026-09-11T18:30:00.000Z");
  expo.occurrences[0]!.timeKind = "date-only";
  out.luma = [item("l-jazz", "Jazz Night"), expo, ...others];
  await sync("2026-09-08T12:00:00Z");
  const first = eventState(db);
  out.luma = others;
  // One miss an hour and a half before it starts, then four after.
  for (const at of ["2026-09-12T12:00:00Z", "2026-09-12T18:00:00Z", "2026-09-13T00:00:00Z", "2026-09-20T00:00:00Z", "2026-10-20T00:00:00Z"])
    expect({ at, delisted: (await sync(at)).delisted }).toEqual({ at, delisted: 0 });
  expect(eventState(db)).toEqual({ id: first.id, state: "active" });
  expect(
    db
      .prepare("SELECT src_event_id AS id, missed_runs AS missed, is_primary AS main FROM listing WHERE state = 'active' ORDER BY id")
      .all(),
  ).toEqual([
    { id: "l-expo", missed: 0, main: 1 },
    { id: "l-jazz", missed: 1, main: 1 },
    { id: "l-more", missed: 0, main: 1 },
    { id: "l-other", missed: 0, main: 1 },
  ]);
  expect(db.prepare("SELECT COUNT(*) AS n FROM listable_event").get()).toEqual({ n: 4 });
  db.close();
});

test("events more than a day old are not resolved again, until a listing of theirs moves to a new date or they come back", async () => {
  const db = memoryDb();
  const { out, adapters } = sources();
  const sync = (at: string) => runSync({ db, adapters, now: () => new Date(at) });
  const other = item("c-other", "Poetry Hour", "2026-10-30T13:30:00.000Z");
  out.communitie = [item("c-jazz", "Jazz Night"), other];
  // The same night, printed an hour later.
  out.luma = [item("l-jazz", "Jazz Night", "2026-09-12T14:30:00.000Z")];
  await sync("2026-09-08T12:00:00Z");
  const { id } = eventState(db);
  const event = () =>
    db
      .prepare(
        `SELECT e.id, e.title, e.starts_at AS startsAt, e.state, l.src_event_id AS main
         FROM event e LEFT JOIN listing l ON l.event_id = e.id AND l.is_primary = 1 WHERE e.id = ?`,
      )
      .get(id);
  const past = { id, title: "Jazz Night", startsAt: "2026-09-12T13:30:00.000Z", state: "active", main: "c-jazz" };
  expect(event()).toEqual(past);
  out.communitie = [other];
  out.luma = "fail";
  // The first listing is a day old here and the second is not. They are one event, so they stay together.
  await sync("2026-09-13T14:00:00Z");
  expect(event()).toEqual(past);
  db.exec("UPDATE listing SET src_title = 'Never read again' WHERE src_event_id IN ('c-jazz', 'l-jazz')");
  await sync("2026-09-14T12:00:00Z");
  expect(event()).toEqual(past);
  expect(db.prepare("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 2 });

  // Its source was off for a run, which delists what only it lists, and is on again.
  db.exec("UPDATE source SET is_enabled = 0 WHERE key IN ('communitie', 'luma')");
  await sync("2026-09-14T18:00:00Z");
  expect(event()).toMatchObject({ state: "delisted" });
  db.exec("UPDATE source SET is_enabled = 1 WHERE key IN ('communitie', 'luma')");
  await sync("2026-09-15T00:00:00Z");
  expect(event()).toMatchObject({ id, state: "active", main: "c-jazz" });

  // Postponed under the same record.
  out.communitie = [item("c-jazz", "Jazz Night", "2026-11-12T13:30:00.000Z"), other];
  await sync("2026-09-15T06:00:00Z");
  expect(event()).toEqual({ ...past, startsAt: "2026-11-12T13:30:00.000Z" });
  // And back: the new date was a mistake.
  out.communitie = [item("c-jazz", "Jazz Night"), other];
  await sync("2026-09-15T12:00:00Z");
  expect(event()).toEqual(past);
  db.close();
});

test("an event that started days ago is still resolved while it runs, and when the source it shows is turned off", async () => {
  const db = memoryDb();
  const { out, adapters } = sources();
  const sync = (at: string) => runSync({ db, adapters, now: () => new Date(at) });
  const expo = (endsAt: string) => {
    const listed = item("c-jazz", "Jazz Night");
    listed.occurrences[0]!.endsAt = endsAt;
    return listed;
  };
  const event = () =>
    db
      .prepare(
        `SELECT e.ends_at AS endsAt, e.booking_url AS link, l.src_event_id AS main
         FROM event e JOIN listing l ON l.event_id = e.id AND l.is_primary = 1 WHERE e.title = 'Jazz Night'`,
      )
      .all();
  out.communitie = [expo("2026-09-20T13:30:00.000Z")];
  out.luma = [item("l-jazz", "Jazz Night")];
  await sync("2026-09-08T12:00:00Z");
  // It runs longer than first said.
  out.communitie = [expo("2026-09-27T13:30:00.000Z")];
  await sync("2026-09-18T12:00:00Z");
  expect(event()).toEqual([{ endsAt: "2026-09-27T13:30:00.000Z", link: "https://example.test/c-jazz", main: "c-jazz" }]);
  // It ended days ago after all, and then runs again.
  for (const [at, endsAt] of [
    ["2026-09-18T18:00:00Z", "2026-09-15T13:30:00.000Z"],
    ["2026-09-19T12:00:00Z", "2026-09-27T13:30:00.000Z"],
  ] as const) {
    out.communitie = [expo(endsAt)];
    await sync(at);
    expect(event()).toMatchObject([{ endsAt }]);
  }

  // A source that is off is not shown, so the page goes over to the other one.
  db.exec("UPDATE source SET is_enabled = 0 WHERE key = 'communitie'");
  await sync("2026-10-20T12:00:00Z");
  expect(event()).toEqual([{ endsAt: null, link: "https://example.test/l-jazz", main: "l-jazz" }]);
  db.close();
});

test("disabling a source hides an event that only it lists, without touching its rows", async () => {
  const db = memoryDb();
  const { out, adapters } = sources();
  out.luma = [item("l-jazz", "Jazz Night")];
  await runSync({ db, adapters, now: () => new Date(AT) });
  const { id } = eventState(db);
  expect(db.prepare("SELECT COUNT(*) AS n FROM listable_event WHERE id = ?").get(id)).toEqual({ n: 1 });

  db.prepare("UPDATE source SET is_enabled = 0 WHERE key = 'luma'").run();
  expect(db.prepare("SELECT COUNT(*) AS n FROM listable_event WHERE id = ?").get(id)).toEqual({ n: 0 });
  expect(db.prepare("SELECT state FROM listing WHERE src_event_id = 'l-jazz'").get()).toEqual({ state: "active" });
  db.close();
});
