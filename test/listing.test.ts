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
  let day = 8;
  const sync = () => {
    const at = new Date(`2026-09-${String(day++).padStart(2, "0")}T00:00:00Z`);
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
