import type { Database } from "bun:sqlite";
import { backfillCatalog, migrate as migrateCatalog } from "./catalog/schema.js";
import { migrate as migrateCuration } from "./curation/schema.js";
import { migrate as migrateIngestion } from "./ingestion/schema.js";
import { migrate as migrateSocial } from "./social/schema.js";
import { migrate as migrateWeb } from "./web/schema.js";

/**
 * Steps that run once per database, in order, after the base schema. `PRAGMA user_version` holds how many have run. Append a new
 * step at the end and never edit, reorder or remove one that has shipped. A step must also be correct on a fresh database, where
 * it runs right after the base schema has created empty tables.
 */
export const STEPS: readonly ((db: Database) => void)[] = [
  // 1: attach venues, re-apply the coordinate rules and classify events stored before each existed.
  backfillCatalog,
  // 2: devices left without a session before the device_goes_with_session trigger existed can never be pushed to again.
  (db) => db.exec("DELETE FROM device WHERE session_id IS NULL"),
];

export function schemaVersion(db: Database): number {
  return (db.query("PRAGMA user_version").get() as { user_version: number }).user_version;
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
    const version = schemaVersion(db);
    // An older build would run against a schema whose later steps it does not know. Refuse rather than misread it.
    if (version > STEPS.length) throw new Error(`database is at schema version ${version}, this build knows ${STEPS.length}`);
    migrateIngestion(db);
    migrateCatalog(db);
    migrateCuration(db);
    migrateWeb(db);
    migrateSocial(db);
    for (const [index, step] of STEPS.entries()) if (index >= version) step(db);
    // A pragma takes no bound parameter; STEPS.length is our own integer.
    if (version < STEPS.length) db.exec(`PRAGMA user_version = ${STEPS.length}`);
  }).immediate();
}
