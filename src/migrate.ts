import type { Database } from "bun:sqlite";
import { migrate as migrateCatalog } from "./catalog/schema.js";
import { migrate as migrateTags } from "./catalog/tag.js";
import { migrate as migrateCuration } from "./curation/schema.js";
import { migrate as migrateIngestion } from "./ingestion/schema.js";
import { migrate as migrateActivity } from "./social/activity.js";
import { migrate as migrateGoingAlone } from "./social/goingAlone.js";
import { migrate as migrateReviews } from "./social/reviews.js";
import { migrate as migrateRsvp } from "./social/rsvp.js";
import { migrate as migrateSocial } from "./social/schema.js";
import { migrate as migrateStats } from "./social/stats.js";
import { hasColumn } from "./utils/db.js";
import { migrate as migrateWeb } from "./web/schema.js";

/**
 * Steps that run once per database, in order, after the base schema. `PRAGMA user_version` holds how many have run. Append a new
 * step at the end and never edit, reorder or remove one that has shipped. A step must also be correct on a fresh database, where
 * it runs right after the base schema has created empty tables.
 *
 * The baseline of 2026-12-10 replaced the earlier history, so the count starts there.
 */
export const STEPS: readonly ((db: Database) => void)[] = [
  // 1. A source's tickets by name and price, on the listing and the event (2026-12-28). A fresh file has both columns from the base.
  (db) => {
    for (const [table, column] of [
      ["listing", "src_tickets"],
      ["event", "tickets"],
    ] as const) {
      if (!hasColumn(db, table, column)) {
        db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(${column}))`);
      }
    }
  },
];

/**
 * Written to `PRAGMA application_id` by the baseline of 2026-12-10. A file with tables but without it was made by the schema
 * before that baseline, which this build cannot read. The value is "trnt" in ASCII.
 */
export const BASELINE_APPLICATION_ID = 0x74726e74;

export function schemaVersion(db: Database): number {
  return (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
}

function applicationId(db: Database): number {
  return (db.query("PRAGMA application_id").get() as { application_id: number }).application_id;
}

function hasTables(db: Database): boolean {
  return db.query("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' LIMIT 1").get() !== null;
}

/**
 * Each module owns its tables and creates them with idempotent DDL (the base). Order matters for web, whose view reads catalog and
 * curation tables, and for social, whose foreign keys point at them. Then each step in STEPS above the stored version runs. All of
 * it is one transaction, with the new user_version written inside it, so a reader in another process sees the schema before or
 * after, never a view between its drop and its create, and a migrate that fails halfway leaves nothing behind.
 */
export function migrate(db: Database): void {
  // WAL persists in the file header, so this runs once and readers inherit it.
  // Readers also stop blocking on the sync's write transaction under WAL. It cannot change inside a transaction.
  db.exec("PRAGMA journal_mode = WAL");
  db.transaction(() => {
    if (applicationId(db) !== BASELINE_APPLICATION_ID) {
      if (hasTables(db)) {
        throw new Error(
          "this database was made by the schema before the 2026-12-10 baseline and cannot be migrated; start from a fresh file (events re-sync, members sign in again)",
        );
      }
      // A pragma takes no bound parameter; the id is our own integer.
      db.exec(`PRAGMA application_id = ${BASELINE_APPLICATION_ID}`);
    }
    const version = schemaVersion(db);
    // An older build would run against a schema whose later steps it does not know. Refuse rather than misread it.
    if (version > STEPS.length) throw new Error(`database is at schema version ${version}, this build knows ${STEPS.length}`);
    migrateCatalog(db);
    migrateTags(db);
    migrateIngestion(db);
    migrateCuration(db);
    migrateWeb(db);
    migrateSocial(db);
    migrateActivity(db);
    migrateReviews(db);
    migrateGoingAlone(db);
    migrateRsvp(db);
    migrateStats(db);
    for (const [index, step] of STEPS.entries()) if (index >= version) step(db);
    // A pragma takes no bound parameter; STEPS.length is our own integer.
    if (version < STEPS.length) db.exec(`PRAGMA user_version = ${STEPS.length}`);
  }).immediate();
}
