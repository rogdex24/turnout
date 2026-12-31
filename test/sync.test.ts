import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { RawEvent } from "../src/ingestion/sources/communitie.js";
import type { SourceAdapter } from "../src/ingestion/sources/types.js";
import { runSync, STORE_BATCH_ITEMS, selectAdapters } from "../src/ingestion/sync.js";
import { migrate } from "../src/migrate.js";
import { openDb as openFile } from "../src/utils/openDb.js";
import { communitieItems, memoryDb } from "./helpers.js";

const fixturesDir = path.join(import.meta.dir, "fixtures");

function loadFixture(name: string): RawEvent[] {
  return JSON.parse(fs.readFileSync(path.join(fixturesDir, name), "utf8")) as RawEvent[];
}

function openDb(): Database {
  return memoryDb();
}

function occurrenceForVenueBackfill(sourceEventId: string, venueName: string): import("../src/catalog/types.js").Occurrence {
  return {
    sourceEventId,
    sourceSlotId: "slot",
    slug: sourceEventId,
    title: sourceEventId,
    description: null,
    timeKind: "timed" as const,
    startsAt: "2026-09-12T13:30:00.000Z",
    endsAt: null,
    venueName,
    address: null,
    latitude: null,
    longitude: null,
    categories: ["comedy"],
    tags: [],
    priceMin: 0,
    isFree: true,
    sourceUrl: `https://example.com/${sourceEventId}`,
  };
}

function activeListings(db: Database) {
  return db.prepare("SELECT * FROM listing WHERE state = 'active' ORDER BY src_starts_at, src_event_id").all() as Record<string, unknown>[];
}

test("a first sync creates one listing per occurrence and skips unapproved events", async () => {
  const db = openDb();
  const result = await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-1.json")) });

  expect(result.created).toBe(5);
  expect(result.updated).toBe(0);
  expect(activeListings(db).length).toBe(5);
  // The fixture lists one session twice, so five listings are four events.
  expect(db.prepare("SELECT COUNT(*) AS n FROM event WHERE state = 'active'").get()).toEqual({ n: 4 });
  db.close();
});

test("a page view written while the sync reads does not fail it", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sync-lock-"));
  try {
    const file = path.join(dir, "a.sqlite");
    const db = openFile(file);
    migrate(db);
    // The server's connection. It writes each time the sync reads the clock, which it does between its reads and its writes too.
    const server = openFile(file);
    server.exec("PRAGMA busy_timeout = 0; CREATE TABLE page_view (n INTEGER)");
    const outcomes = { written: 0, refused: 0 };
    const now = () => {
      try {
        server.exec("INSERT INTO page_view VALUES (1)");
        outcomes.written++;
      } catch {
        outcomes.refused++; // the sync holds the write lock
      }
      return new Date("2026-07-01T06:00:00.000Z");
    };
    await runSync({ db, now, fetchedBySource: communitieItems(loadFixture("events-page-1.json")) });
    expect(db.query("SELECT state, error FROM sync_run").all()).toEqual([{ state: "success", error: null }]);
    expect(outcomes).toEqual({ written: expect.any(Number), refused: expect.any(Number) });
    expect(Math.min(outcomes.written, outcomes.refused)).toBeGreaterThan(0);
    server.close();
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test("re-running with the same payload is idempotent: no new rows, no false updates counted as creates", async () => {
  const db = openDb();
  await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-1.json")) });
  const second = await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-1.json")) });

  expect(second.created).toBe(0);
  expect(second.updated).toBe(5);
  expect(activeListings(db).length).toBe(5);
  expect(db.prepare("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 4 });
  db.close();
});

test("names sent with HTML codes are stored as people read them, and share one venue with the plain spelling", async () => {
  const db = openDb();
  const coded = { ...occurrenceForVenueBackfill("coded", "Spaces &amp; Events"), title: "Women&#39;s run", organiser: "Run &amp; Chai" };
  const plain = occurrenceForVenueBackfill("plain", "Spaces & Events");
  await runSync({
    db,
    fetchedBySource: { luma: [coded, plain].map((occurrence) => ({ id: occurrence.sourceEventId, raw: {}, occurrences: [occurrence] })) },
  });
  expect(db.prepare("SELECT src_title, src_venue_name, src_organiser FROM listing WHERE src_event_id = 'coded'").get()).toEqual({
    src_title: "Women's run",
    src_venue_name: "Spaces & Events",
    src_organiser: "Run & Chai",
  });
  expect(db.prepare("SELECT name FROM venue").all()).toEqual([{ name: "Spaces & Events" }]);
  db.close();
});

test("a changed field is reflected without creating a duplicate row", async () => {
  const db = openDb();
  await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-1.json")) });
  await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-2.json")) });

  const boulderJam = db
    .prepare("SELECT src_price_min AS priceMin FROM listing WHERE src_event_id = ? AND src_slot_id = ?")
    .get("6767a79f-3c9a-4cfb-8434-930cf88fdf95", "74a6903c-c933-46cd-8b05-0439233ecb61") as { priceMin: number };
  expect(boulderJam.priceMin).toBe(750);
  db.close();
});

test("events missing for one run get a strike but stay active; missing for two runs get delisted", async () => {
  const db = openDb();
  // Before the events start: a miss after that is no strike.
  const now = () => new Date("2026-09-08T12:00:00Z");
  await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-1.json")), now });
  await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-2.json")), now });
  const afterSecondRun = db
    .prepare("SELECT state AS status, missed_runs FROM listing WHERE src_event_id = ?")
    .get("90a734a9-898a-43ab-8312-6eaa908d339c") as { status: string; missed_runs: number };
  expect(afterSecondRun.status).toBe("active");
  expect(afterSecondRun.missed_runs).toBe(1);

  await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-3.json")), now });
  const afterThirdRun = db
    .prepare("SELECT state AS status FROM listing WHERE src_event_id = ?")
    .get("90a734a9-898a-43ab-8312-6eaa908d339c") as {
    status: string;
  };
  expect(afterThirdRun.status).toBe("delisted");

  const quizNight = db
    .prepare("SELECT state AS status, missed_runs FROM listing WHERE src_event_id = ?")
    .get("unrelated-event-same-night") as {
    status: string;
    missed_runs: number;
  };
  expect(quizNight.status).toBe("active");
  expect(quizNight.missed_runs).toBe(1);

  const total = db.prepare("SELECT COUNT(*) AS count FROM listing").get() as { count: number };
  expect(total.count).toBe(5);
  db.close();
});

test("the fuzzy dedupe pass links the same real event from two sources to one event, the better source primary", async () => {
  // Same-source near-duplicates must stay separate (primary key / never second-guess
  // one source). Cross-source fuzzy match is what this pass is for: 90-min window,
  // venue + title similarity, earliest first_seen becomes canonical (data-model.md 8).
  const db = openDb();
  const occurrence = (
    overrides: Partial<Omit<import("../src/catalog/types.js").Occurrence, "timeKind">> = {},
  ): import("../src/catalog/types.js").Occurrence => ({
    sourceEventId: "evt-a",
    sourceSlotId: "slot-a",
    slug: "open-mic-lamakaan",
    title: "Open Mic at Lamakaan",
    description: null,
    timeKind: "timed" as const,
    startsAt: "2026-09-12T13:30:00.000Z",
    endsAt: null,
    venueName: "Lamakaan",
    address: null,
    latitude: null,
    longitude: null,
    categories: ["comedy"],
    tags: [],
    priceMin: 0,
    isFree: true,
    sourceUrl: "https://example.com/a",
    ...overrides,
  });

  await runSync({
    db,
    fetchedBySource: {
      communitie: [
        {
          id: "evt-a",
          raw: { id: "evt-a" },
          occurrences: [occurrence()],
        },
      ],
      allevents: [
        {
          id: "evt-b",
          raw: { id: "evt-b" },
          occurrences: [
            occurrence({
              sourceEventId: "evt-b",
              sourceSlotId: "slot-b",
              slug: "open-mic-night-lamakaan",
              title: "Open Mic Night at Lamakaan Hyderabad",
              startsAt: "2026-09-12T14:00:00.000Z",
              venueName: "Lamakaan: Hyderabad",
              sourceUrl: "https://example.com/b",
            }),
          ],
        },
      ],
    },
  });

  const bySource = db.prepare(
    "SELECT l.event_id AS eventId, l.is_primary AS isPrimary FROM listing l JOIN source s ON s.id = l.source_id WHERE s.key = ?",
  );
  const first = bySource.get("communitie") as { eventId: string; isPrimary: number };
  const second = bySource.get("allevents") as { eventId: string; isPrimary: number };

  expect(first.isPrimary).toBe(1);
  expect(second.isPrimary).toBe(0);
  expect(first.eventId).toBe(second.eventId);
  expect(db.prepare("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 1 });
  db.close();
});

test("the fuzzy dedupe pass also links a same-source resubmit to one event", async () => {
  const db = openDb();
  await runSync({ db, fetchedBySource: communitieItems(loadFixture("events-page-1.json")) });

  const listing = db.prepare("SELECT event_id AS eventId, is_primary AS isPrimary FROM listing WHERE src_event_id = ?");
  const merakee = listing.get("90a734a9-898a-43ab-8312-6eaa908d339c") as { eventId: string; isPrimary: number };
  const duplicate = listing.get("duplicate-listing-id-0000") as { eventId: string; isPrimary: number };

  expect(merakee.isPrimary).toBe(1);
  expect(duplicate.isPrimary).toBe(0);
  expect(merakee.eventId).toBe(duplicate.eventId);
  db.close();
});

describe("selectAdapters", () => {
  const adapter = (name: string, optIn?: boolean): SourceAdapter => ({ name, optIn, fetch: async () => [] });
  const all = [adapter("communitie"), adapter("luma"), adapter("agent:grok", true)];

  test("a default sync skips opt-in sources", () => {
    expect(selectAdapters(all).map((a) => a.name)).toEqual(["communitie", "luma"]);
  });

  test("a named opt-in source runs", () => {
    expect(selectAdapters(all, ["agent:grok"]).map((a) => a.name)).toEqual(["agent:grok"]);
  });
});

test("a caller-supplied runId names the sync_run row", async () => {
  const db = openDb();
  const runId = "11111111-2222-4333-8444-555555555555";
  const result = await runSync({ db, runId, fetchedBySource: {} });
  expect(result.runId).toBe(runId);
  expect((db.prepare("SELECT state AS status FROM sync_run WHERE id = ?").get(runId) as { status: string }).status).toBe("success");
  db.close();
});

describe("storing in batches", () => {
  const item = (n: number, startsAt: string | null = "2026-09-12T13:30:00.000Z") => ({
    id: `batch-${n}`,
    raw: { id: `batch-${n}` },
    occurrences: [{ ...occurrenceForVenueBackfill(`batch-${n}`, `Venue ${n}`), startsAt: startsAt as string }],
  });

  test("each batch is its own short transaction, and the final state is the same as one big one", async () => {
    const db = openDb();
    let transactions = 0;
    const real = db.transaction.bind(db);
    db.transaction = ((fn: never) => {
      transactions += 1;
      return real(fn);
    }) as typeof db.transaction;
    const many = Array.from({ length: STORE_BATCH_ITEMS * 2 + 5 }, (_, n) => item(n));
    const result = await runSync({ db, fetchedBySource: { communitie: many } });
    expect(result.created).toBe(many.length);
    // Three store batches, then reconcile with dedupe, then the prune.
    expect(transactions).toBe(5);
    // Dedupe saw every new listing: none is left without an event.
    expect(db.prepare("SELECT COUNT(*) AS n FROM listing WHERE event_id IS NULL").get()).toEqual({ n: 0 });
    db.close();
  });

  test("a run that fails in a later batch delists nothing and shows none of its new rows", async () => {
    const db = openDb();
    // Before the events start: one that has started is not delisted whatever a source says.
    const now = () => new Date("2026-09-08T12:00:00Z");
    const first = Array.from({ length: 10 }, (_, n) => item(n));
    await runSync({ db, fetchedBySource: { communitie: first }, now });
    await runSync({ db, fetchedBySource: { communitie: first }, now });
    const fresh = Array.from({ length: STORE_BATCH_ITEMS + 10 }, (_, n) => item(100 + n));
    // A broken record in the second batch: starts_at may not be null.
    const broken = [...fresh, item(999, null)];
    await expect(runSync({ db, fetchedBySource: { communitie: broken }, now })).rejects.toThrow();
    expect(db.prepare("SELECT COUNT(*) AS n FROM listing WHERE src_event_id LIKE 'batch-1__'").get()).toEqual({
      n: STORE_BATCH_ITEMS,
    });
    // The stored listings of the failed run have no event, so nothing of theirs is public.
    expect(db.prepare("SELECT COUNT(*) AS n FROM listing WHERE src_event_id LIKE 'batch-1__' AND event_id IS NOT NULL").get()).toEqual({
      n: 0,
    });
    expect(db.prepare("SELECT COUNT(*) AS n FROM event WHERE state = 'active'").get()).toEqual({ n: 10 });
    db.close();
  });
});

test("a listing whose title has no letter or digit is held, whatever the source, and counted as held", async () => {
  const db = openDb();
  const titled = (id: string, title: string) => ({
    id,
    raw: {},
    occurrences: [{ ...occurrenceForVenueBackfill(id, "Lamakaan"), title }],
  });
  await runSync({
    db,
    now: () => new Date("2026-09-08T00:00:00.000Z"),
    fetchedBySource: { luma: [titled("empty", ""), titled("marks", "\u{1F389} !!"), titled("telugu", "\u0C2E\u0C3E")] },
  });
  expect(db.query("SELECT title FROM event").all()).toEqual([{ title: "\u0C2E\u0C3E" }]);
  expect(db.query("SELECT items_fetched, occurrences FROM sync_run_source").all()).toEqual([{ items_fetched: 3, occurrences: 1 }]);
});
