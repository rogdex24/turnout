import type { Database } from "bun:sqlite";
import { migrate as migrateCityPlace } from "./catalog/cityPlace.js";
import { migrate as migrateEdition } from "./catalog/edition.js";
import { migrate as migrateCatalog } from "./catalog/schema.js";
import { migrate as migrateTags } from "./catalog/tag.js";
import { migrate as migrateCuration } from "./curation/schema.js";
import { migrate as migrateIngestion } from "./ingestion/schema.js";
import { migrate as migrateActivity } from "./social/activity.js";
import { migrate as migrateEventChanges } from "./social/eventChanges.js";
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
  // 2. `view_log.source` takes 'picks' (2026-12-28). A CHECK cannot be altered, so the table is made again with its rows. A fresh file
  // has the new CHECK from the base.
  (db) => {
    const table = db.query("SELECT sql FROM sqlite_master WHERE name = 'view_log'").get() as { sql: string };
    if (table.sql.includes("'picks'")) return;
    db.exec(`
      CREATE TABLE view_log_new (
        day TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('event', 'host', 'reel_seen', 'reel_watched', 'host_website', 'host_instagram')),
        target_id TEXT NOT NULL,
        viewer TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('home', 'search', 'reel', 'event', 'host', 'saved', 'picks', 'link', 'notice', 'site')),
        viewer_area TEXT,
        n INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (day, kind, target_id, viewer, source)
      ) STRICT, WITHOUT ROWID;
      INSERT INTO view_log_new (day, kind, target_id, viewer, source, viewer_area, n)
        SELECT day, kind, target_id, viewer, source, viewer_area, n FROM view_log;
      DROP TABLE view_log;
      ALTER TABLE view_log_new RENAME TO view_log;
      CREATE INDEX idx_view_log_target ON view_log(kind, target_id, day);
    `);
  },
  // 3. `notice.kind` takes 'event_changed' and 'event_called_off', and a notice can carry a detail (2026-12-28). `push_delivery` points
  // at `notice` and is deleted with it, so both are made again with their rows. A fresh file has the new shape from the base.
  (db) => {
    const table = db.query("SELECT sql FROM sqlite_master WHERE name = 'notice'").get() as { sql: string };
    if (table.sql.includes("'event_called_off'")) return;
    db.exec(`
      CREATE TABLE notice_new (
        id TEXT PRIMARY KEY,
        member_id TEXT NOT NULL REFERENCES member(id) ON DELETE CASCADE,
        kind TEXT NOT NULL CHECK (kind IN ('ticket_approved', 'ticket_rejected', 'handle_rejected', 'group_confirmed', 'group_changed',
          'group_smaller', 'group_called_off', 'no_group', 'meet_card_live', 'head_over', 'thread_message', 'morning_after',
          'event_reminder', 'new_date_from_followed', 'review_request', 'host_reply', 'event_changed', 'event_called_off')),
        plan_id TEXT,
        group_id TEXT,
        event_id TEXT,
        dedupe_key TEXT NOT NULL UNIQUE,
        created_at TEXT NOT NULL,
        read_at TEXT,
        stale_after TEXT NOT NULL,
        push_state TEXT NOT NULL DEFAULT 'pending' CHECK (push_state IN ('pending', 'sending', 'sent', 'stale', 'no_device', 'not_sent')),
        claimed_at TEXT,
        pushed_at TEXT,
        retry_at TEXT,
        detail TEXT CHECK (detail IS NULL OR json_valid(detail))
      ) STRICT;
      INSERT INTO notice_new (id, member_id, kind, plan_id, group_id, event_id, dedupe_key, created_at, read_at, stale_after, push_state,
          claimed_at, pushed_at, retry_at)
        SELECT id, member_id, kind, plan_id, group_id, event_id, dedupe_key, created_at, read_at, stale_after, push_state,
          claimed_at, pushed_at, retry_at FROM notice;
      CREATE TABLE push_delivery_new (
        id TEXT PRIMARY KEY,
        notice_id TEXT NOT NULL REFERENCES notice_new(id) ON DELETE CASCADE,
        device_id TEXT NOT NULL REFERENCES device(id) ON DELETE CASCADE,
        expo_ticket_id TEXT,
        state TEXT NOT NULL CHECK (state IN ('ticketed', 'delivered', 'failed', 'device_gone')),
        error_code TEXT,
        created_at TEXT NOT NULL,
        receipt_checked_at TEXT
      ) STRICT;
      INSERT INTO push_delivery_new (id, notice_id, device_id, expo_ticket_id, state, error_code, created_at, receipt_checked_at)
        SELECT id, notice_id, device_id, expo_ticket_id, state, error_code, created_at, receipt_checked_at FROM push_delivery;
      DROP TABLE push_delivery;
      DROP TABLE notice;
      -- The rename points push_delivery_new at the new name too.
      ALTER TABLE notice_new RENAME TO notice;
      ALTER TABLE push_delivery_new RENAME TO push_delivery;
      CREATE INDEX idx_notice_member ON notice(member_id, id);
      CREATE INDEX idx_notice_push ON notice(push_state, created_at);
      CREATE INDEX idx_notice_created ON notice(created_at);
      CREATE INDEX idx_push_delivery_notice ON push_delivery(notice_id);
      CREATE INDEX idx_push_delivery_receipt ON push_delivery(state, created_at);
      CREATE INDEX idx_push_delivery_created ON push_delivery(created_at);
    `);
  },
  // 4. What the evening is like and how to find the host, on the organiser, and the event's own line (2026-12-28). A fresh file has them
  // from the base. `find_us` comes before the two columns whose CHECK reads it.
  (db) => {
    for (const [table, column, check] of [
      ["organiser", "food", "food IS NULL OR food IN ('veg_only', 'veg_available', 'none')"],
      ["organiser", "alcohol", "alcohol IS NULL OR alcohol IN ('none', 'served')"],
      ["organiser", "taking_part", "taking_part IS NULL OR taking_part IN ('watch_ok', 'everyone_joins')"],
      ["organiser", "find_us", "find_us IS NULL OR length(find_us) BETWEEN 1 AND 120"],
      ["organiser", "find_us_checked_at", "(find_us_checked_at IS NULL) = (find_us IS NULL)"],
      ["event", "find_us", "find_us IS NULL OR length(find_us) BETWEEN 1 AND 120"],
    ] as const) {
      if (!hasColumn(db, table, column)) db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} TEXT CHECK (${check})`);
    }
    if (!hasColumn(db, "organiser", "find_us_venue_id")) {
      db.exec(
        "ALTER TABLE organiser ADD COLUMN find_us_venue_id TEXT REFERENCES venue(id) CHECK ((find_us_venue_id IS NULL) = (find_us IS NULL))",
      );
    }
  },
  // 5. `view_log.source` takes 'place' (2026-12-28), the same way as step 2.
  (db) => {
    const table = db.query("SELECT sql FROM sqlite_master WHERE name = 'view_log'").get() as { sql: string };
    if (table.sql.includes("'place'")) return;
    db.exec(`
      CREATE TABLE view_log_new (
        day TEXT NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('event', 'host', 'reel_seen', 'reel_watched', 'host_website', 'host_instagram')),
        target_id TEXT NOT NULL,
        viewer TEXT NOT NULL,
        source TEXT NOT NULL CHECK (source IN ('home', 'search', 'reel', 'event', 'host', 'saved', 'picks', 'place', 'link', 'notice', 'site')),
        viewer_area TEXT,
        n INTEGER NOT NULL DEFAULT 1,
        PRIMARY KEY (day, kind, target_id, viewer, source)
      ) STRICT, WITHOUT ROWID;
      INSERT INTO view_log_new (day, kind, target_id, viewer, source, viewer_area, n)
        SELECT day, kind, target_id, viewer, source, viewer_area, n FROM view_log;
      DROP TABLE view_log;
      ALTER TABLE view_log_new RENAME TO view_log;
      CREATE INDEX idx_view_log_target ON view_log(kind, target_id, day);
    `);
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
    migrateEdition(db);
    migrateCityPlace(db);
    migrateIngestion(db);
    migrateCuration(db);
    migrateWeb(db);
    migrateSocial(db);
    migrateActivity(db);
    migrateReviews(db);
    migrateGoingAlone(db);
    migrateRsvp(db);
    migrateEventChanges(db);
    migrateStats(db);
    for (const [index, step] of STEPS.entries()) if (index >= version) step(db);
    // A pragma takes no bound parameter; STEPS.length is our own integer.
    if (version < STEPS.length) db.exec(`PRAGMA user_version = ${STEPS.length}`);
  }).immediate();
}
