import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { putEvent } from "../src/ingestion/putEvent.js";
import { BASELINE_APPLICATION_ID, migrate, STEPS, schemaVersion } from "../src/migrate.js";
import { openDb } from "../src/utils/openDb.js";

const viewSql = (db: ReturnType<typeof openDb>, name: string) =>
  (db.query("SELECT sql FROM sqlite_master WHERE type = 'view' AND name = ?").get(name) as { sql: string } | null)?.sql;

test("a reader in another process never sees a view missing while migrate runs again and again", async () => {
  const dir = mkdtempSync(join(tmpdir(), "turnout-migrate-"));
  try {
    const path = join(dir, "db.sqlite");
    const db = openDb(path);
    migrate(db);
    const reader = Bun.spawn(
      [
        process.execPath,
        "-e",
        `const { Database } = require("bun:sqlite");
         const db = new Database(${JSON.stringify(path)}, { readonly: true });
         db.exec("PRAGMA busy_timeout = 5000");
         let errors = 0, reads = 0;
         const end = Date.now() + 1500;
         while (Date.now() < end) {
           try { db.query("SELECT COUNT(*) FROM listable_event").get(); reads++; }
           catch (e) { if (!String(e).includes("locked") && !String(e).includes("busy")) errors++; }
         }
         console.log(JSON.stringify({ errors, reads }));`,
      ],
      { stdout: "pipe" },
    );
    const end = Date.now() + 1500;
    while (Date.now() < end) {
      migrate(db);
      await Bun.sleep(0);
    }
    const result = JSON.parse(await new Response(reader.stdout).text()) as { errors: number; reads: number };
    expect(result.reads).toBeGreaterThan(0);
    expect(result.errors).toBe(0);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("migrate leaves an unchanged view alone and replaces a changed one", () => {
  const dir = mkdtempSync(join(tmpdir(), "turnout-migrate-"));
  try {
    const db = openDb(join(dir, "db.sqlite"));
    migrate(db);
    const before = viewSql(db, "listable_event");
    const version = () => (db.query("PRAGMA schema_version").get() as { schema_version: number }).schema_version;
    const v = version();
    migrate(db);
    expect(version()).toBe(v);
    db.exec("DROP VIEW listable_event; CREATE VIEW listable_event AS SELECT * FROM event");
    migrate(db);
    expect(viewSql(db, "listable_event")).toBe(before);
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test("a fresh database ends at the latest schema version", () => {
  const db = openDb(":memory:");
  migrate(db);
  expect(schemaVersion(db)).toBe(STEPS.length);
  db.close();
});

test("migrate refuses a database made by the schema before the baseline and changes nothing in it", () => {
  const db = openDb(":memory:");
  // The old line created event with a status column and ended at user_version 2, with no application id.
  db.exec("CREATE TABLE event (id TEXT PRIMARY KEY, status TEXT NOT NULL DEFAULT 'active'); PRAGMA user_version = 2");
  expect(() => migrate(db)).toThrow("start from a fresh file");
  expect(db.query("SELECT name FROM sqlite_master WHERE type = 'table'").all()).toEqual([{ name: "event" }]);
  expect(db.query("PRAGMA application_id").get()).toEqual({ application_id: 0 });
  db.close();
});

test("a fresh file is stamped as the new baseline, and migrating it again is accepted", () => {
  const db = openDb(":memory:");
  migrate(db);
  expect(db.query("PRAGMA application_id").get()).toEqual({ application_id: BASELINE_APPLICATION_ID });
  migrate(db);
  expect(db.query("SELECT slug, timezone FROM city").all()).toEqual([{ slug: "hyderabad", timezone: "Asia/Kolkata" }]);
  db.close();
});

test("every catalog, ingestion and curation table is STRICT", () => {
  const db = openDb(":memory:");
  migrate(db);
  for (const table of ["city", "venue", "event", "sync_run", "sync_run_source", "raw_payload", "mute_rule", "edition", "edition_item"]) {
    const row = db.query("SELECT strict FROM pragma_table_list WHERE name = ?").get(table) as { strict: number } | null;
    expect({ table, strict: row?.strict }).toEqual({ table, strict: 1 });
  }
  db.close();
});

test("migrate refuses a database from a newer build", () => {
  const db = openDb(":memory:");
  db.exec(`PRAGMA user_version = ${STEPS.length + 1}`);
  expect(() => migrate(db)).toThrow("schema version");
  db.close();
});

test("step 1 gives a filled database the ticket columns and keeps its rows", () => {
  const db = openDb(":memory:");
  migrate(db);
  putEvent(db, {
    id: "old",
    title: "Old",
    startsAt: "2026-12-31T13:30:00.000Z",
    venueId: null,
    priceMin: 1999,
    at: "2026-12-01T00:00:00.000Z",
  });
  // As version 0 left the file: neither column. The views are rebuilt around the change, as a deployed file would have them.
  const views = ["event_summary", "listable_event"].map((name) => viewSql(db, name)!); // both exist after migrate
  db.exec("DROP VIEW listable_event; DROP VIEW event_summary");
  db.exec("ALTER TABLE event DROP COLUMN tickets; ALTER TABLE listing DROP COLUMN src_tickets");
  for (const sql of views) db.exec(sql);
  db.exec("PRAGMA user_version = 0");
  migrate(db);
  expect(schemaVersion(db)).toBe(STEPS.length);
  expect(db.query("SELECT price_min, tickets FROM event_summary").get()).toEqual({ price_min: 1999, tickets: "[]" });
  expect(db.query("SELECT src_price_min, src_tickets FROM listing").get()).toEqual({ src_price_min: 1999, src_tickets: "[]" });
  expect(() => db.exec("UPDATE event SET tickets = 'Female 1999'")).toThrow("CHECK");
  expect(() => db.exec("UPDATE listing SET src_tickets = 'Female 1999'")).toThrow("CHECK");
  migrate(db);
  db.close();
});

test("step 2 lets the views say they came from the picks and keeps the counts", () => {
  const db = openDb(":memory:");
  migrate(db);
  const now = db.query("SELECT sql FROM sqlite_master WHERE name = 'view_log'").get() as { sql: string };
  // As version 1 left the file.
  db.exec("DROP TABLE view_log");
  db.exec(now.sql.replace("'picks', ", ""));
  db.exec("CREATE INDEX idx_view_log_target ON view_log(kind, target_id, day)");
  const add = (source: string) => db.exec(`INSERT INTO view_log VALUES ('2026-12-27', 'event', 'e1', 'code', '${source}', 'madhapur', 3)`);
  add("home");
  expect(() => add("picks")).toThrow("CHECK");
  db.exec("PRAGMA user_version = 1");
  migrate(db);
  expect(schemaVersion(db)).toBe(STEPS.length);
  add("picks");
  expect(db.query("SELECT source, viewer_area, n FROM view_log ORDER BY source").all()).toEqual([
    { source: "home", viewer_area: "madhapur", n: 3 },
    { source: "picks", viewer_area: "madhapur", n: 3 },
  ]);
  expect(() => add("elsewhere")).toThrow("CHECK");
  expect(db.query("SELECT 1 AS found FROM sqlite_master WHERE name = 'idx_view_log_target'").get()).toEqual({ found: 1 });
  db.close();
});
