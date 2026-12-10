import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate, STEPS, schemaVersion } from "../src/migrate.js";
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
           try { db.query("SELECT COUNT(*) FROM listable_event").get(); db.query("SELECT COUNT(*) FROM eligible_show").get(); reads++; }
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

test("a database at version 0 with old data is fixed once, and a second migrate changes nothing", () => {
  const db = openDb(":memory:");
  migrate(db);
  const at = "2026-09-01T00:00:00.000Z";
  db.exec(`INSERT INTO event (id, source_event_id, source_slot_id, title, starts_at, venue_name, categories, source_url, content_hash,
             first_seen_at, last_seen_at, last_seen_run_id, updated_at)
           VALUES ('e1', 's', 's', 'Open mic comedy night', '${at}', 'Lamakaan', '["comedy"]', 'u', 'h', '${at}', '${at}', 'r', '${at}')`);
  db.exec(`INSERT INTO member (id, phone_e164, created_at, updated_at) VALUES ('m1', '+10000000000', '${at}', '${at}')`);
  db.exec(`INSERT INTO device (id, member_id, session_id, expo_token, platform, created_at, last_seen_at)
           VALUES ('d1', 'm1', NULL, 'token', 'android', '${at}', '${at}')`);
  db.exec("PRAGMA user_version = 0");

  migrate(db);
  expect(schemaVersion(db)).toBe(STEPS.length);
  const event = db.query("SELECT venue_id, category FROM event WHERE id = 'e1'").get() as { venue_id: string | null; category: string };
  expect(event.venue_id).not.toBeNull();
  expect(event.category).toBe("comedy");
  expect(db.query("SELECT COUNT(*) AS n FROM device").get()).toEqual({ n: 0 });

  // At the latest version the steps are skipped: a row they would fix stays as it is.
  db.exec("UPDATE event SET category = 'other'");
  const schema = (db.query("PRAGMA schema_version").get() as { schema_version: number }).schema_version;
  migrate(db);
  expect((db.query("PRAGMA schema_version").get() as { schema_version: number }).schema_version).toBe(schema);
  expect(db.query("SELECT category FROM event WHERE id = 'e1'").get()).toEqual({ category: "other" });
  db.close();
});

test("migrate refuses a database from a newer build", () => {
  const db = openDb(":memory:");
  db.exec(`PRAGMA user_version = ${STEPS.length + 1}`);
  expect(() => migrate(db)).toThrow("schema version");
  db.close();
});
