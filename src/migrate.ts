import type { Database } from "bun:sqlite";
import { migrate as migrateCatalog } from "./catalog/schema.js";
import { migrate as migrateCuration } from "./curation/schema.js";
import { migrate as migrateIngestion } from "./ingestion/schema.js";
import { migrate as migrateSocial } from "./social/schema.js";
import { migrate as migrateWeb } from "./web/schema.js";

/**
 * Each module owns its tables. Order matters for web, whose view reads catalog and curation tables, and for social, whose foreign
 * keys point at them. All of it is one transaction, so a reader in another process sees the schema before or after, never a view
 * between its drop and its create, and a migrate that fails halfway leaves nothing behind.
 */
export function migrate(db: Database): void {
  // WAL persists in the file header, so this runs once and readers inherit it.
  // Readers also stop blocking on the sync's write transaction under WAL. It cannot change inside a transaction.
  db.exec("PRAGMA journal_mode = WAL");
  db.transaction(() => {
    migrateIngestion(db);
    migrateCatalog(db);
    migrateCuration(db);
    migrateWeb(db);
    migrateSocial(db);
  }).immediate();
}
