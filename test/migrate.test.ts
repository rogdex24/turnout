import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "../src/migrate.js";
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
