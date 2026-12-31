import { Database } from "bun:sqlite";

/** How long a handle waits for another writer before it fails. */
export const BUSY_TIMEOUT_MS = 5000;

export interface OpenDbOptions {
  /** Read-only handles never set the journal mode: the writer owns it. */
  readonly?: boolean;
  /** Create the file when it is missing. Writable handles only. Default true. */
  create?: boolean;
}

/**
 * The one way the server, the admin, sync and the tests open the SQLite file. Three writer processes
 * (serve, admin, sync) share one WAL file, so every handle waits out another writer for up to five
 * seconds instead of failing, commits sync at WAL checkpoints, and every handle enforces foreign keys (SQLite leaves them off by default).
 * See https://www.sqlite.org/wal.html.
 */
export function openDb(path: string, { readonly = false, create = true }: OpenDbOptions = {}): Database {
  const db = readonly ? new Database(path, { readonly: true, strict: true }) : new Database(path, { create, strict: true });
  // busy_timeout first: switching the journal mode takes a lock too.
  db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  if (!readonly) db.exec("PRAGMA journal_mode = WAL");
  // NORMAL syncs the WAL at checkpoints, not every commit: about 4x the write throughput (the hot-show bench, on the archive/go-together tag). A power loss can drop
  // the last commits but never corrupts the file, the same window Litestream's one-second replication already accepts.
  db.exec("PRAGMA synchronous = NORMAL");
  db.exec("PRAGMA foreign_keys = ON");
  // SQLite only marks deleted rows as free space. This writes zeros over them, so an erased phone number is not in the next backup.
  if (!readonly) db.exec("PRAGMA secure_delete = ON");
  return db;
}
