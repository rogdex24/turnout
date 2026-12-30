import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { BASELINE_APPLICATION_ID, migrate, STEPS, schemaVersion } from "../src/migrate.js";
import { addNotice } from "../src/social/notices.js";
import { openDb } from "../src/utils/openDb.js";
import { seedMember, seedSession } from "./helpers/socialFixture.js";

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
  for (const table of [
    "city",
    "city_place",
    "venue",
    "event",
    "sync_run",
    "sync_run_source",
    "raw_payload",
    "mute_rule",
    "edition",
    "edition_item",
  ]) {
    const row = db.query("SELECT strict FROM pragma_table_list WHERE name = ?").get(table) as { strict: number } | null;
    expect({ table, strict: row?.strict }).toEqual({ table, strict: 1 });
  }
  db.close();
});

test("a filled database from before the review queue, the reader and the search of ads gets their tables and keeps its events", () => {
  const db = openDb(":memory:");
  migrate(db);
  const at = "2026-12-01T00:00:00.000Z";
  const venueId = resolveVenueId(db, { name: "Moss Room", address: null, area: "madhapur", nowIso: at });
  putEvent(db, { id: "held", title: "Clay evening", startsAt: "2027-01-03T11:30:00.000Z", venueId, venueName: "Moss Room", at });
  db.exec("DROP TABLE post_event; DROP TABLE post; DROP TABLE instagram_account; DROP TABLE ad_host; DROP TABLE ad_search");
  migrate(db);
  expect(db.query("SELECT id FROM listable_event").values()).toEqual([["held"]]);
  const add = (id: string, state: string, decidedAt: string | null) =>
    db
      .query(
        "INSERT INTO post (id, url, host, caption, posted_at, state, decided_at, created_at) VALUES (?1, ?1, 'h', 'c', ?4, ?2, ?3, ?4)",
      )
      .run(id, state, decidedAt, at);
  add("a", "waiting", null);
  add("b", "rejected", at);
  // A post is decided exactly when it says when.
  expect(() => add("c", "waiting", at)).toThrow("CHECK");
  expect(() => add("d", "approved", null)).toThrow("CHECK");
  expect(() => add("e", "lost", at)).toThrow("CHECK");
  expect(() => add("a", "waiting", null)).toThrow("UNIQUE");
  db.query("INSERT INTO post_event (post_id, event_id) VALUES ('a', 'held')").run();
  // One event comes from one post.
  expect(() => db.query("INSERT INTO post_event (post_id, event_id) VALUES ('b', 'held')").run()).toThrow("UNIQUE");
  db.query("INSERT INTO instagram_account (name, added_at) VALUES ('quiet.clay', ?)").run(at);
  db.query("INSERT INTO ad_host (page_id, name, ad_url, words, found_at) VALUES ('77', 'Quiet Clay', 'u', 'w', ?)").run(at);
  db.query("INSERT INTO ad_search (query, last_worked_at) VALUES ('clay', ?)").run(at);
  // Another start keeps what is there.
  migrate(db);
  expect(db.query("SELECT name, instagram, rejected_at FROM ad_host").values()).toEqual([["Quiet Clay", null, null]]);
  expect(db.query("SELECT query, last_failure FROM ad_search").values()).toEqual([["clay", null]]);
  expect(() => db.exec("UPDATE ad_host SET instagram = 'Quiet.Clay'")).toThrow("CHECK");
  expect(db.query("SELECT * FROM instagram_account").all()).toEqual([
    { name: "quiet.clay", added_at: at, last_read_at: null, last_failure: null },
  ]);
  expect(() => db.query("INSERT INTO instagram_account (name, added_at) VALUES ('Quiet.Clay', ?)").run(at)).toThrow("CHECK");
  expect(db.query("SELECT COUNT(*) AS n FROM post").get()).toEqual({ n: 2 });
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
  const views = ["event_summary", "listable_event", "gone_event"].map((name) => viewSql(db, name)!); // both exist after migrate
  db.exec("DROP VIEW gone_event; DROP VIEW listable_event; DROP VIEW event_summary");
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

test.each([
  ["step 2", "picks", 1],
  ["step 5", "place", 4],
])("%s lets the views say they came from the %s and keeps the counts", (_step, source, version) => {
  const db = openDb(":memory:");
  migrate(db);
  const now = db.query("SELECT sql FROM sqlite_master WHERE name = 'view_log'").get() as { sql: string };
  // As the version before the step left the file.
  db.exec("DROP TABLE view_log");
  db.exec(now.sql.replace(version === 1 ? "'picks', 'place', " : "'place', ", ""));
  db.exec("CREATE INDEX idx_view_log_target ON view_log(kind, target_id, day)");
  const add = (source: string) => db.exec(`INSERT INTO view_log VALUES ('2026-12-27', 'event', 'e1', 'code', '${source}', 'madhapur', 3)`);
  add("home");
  expect(() => add(source)).toThrow("CHECK");
  db.exec(`PRAGMA user_version = ${version}`);
  migrate(db);
  expect(schemaVersion(db)).toBe(STEPS.length);
  add(source);
  expect(db.query("SELECT source, viewer_area, n FROM view_log ORDER BY source").all()).toEqual([
    { source: "home", viewer_area: "madhapur", n: 3 },
    { source, viewer_area: "madhapur", n: 3 },
  ]);
  expect(() => add("elsewhere")).toThrow("CHECK");
  expect(db.query("SELECT 1 AS found FROM sqlite_master WHERE name = 'idx_view_log_target'").get()).toEqual({ found: 1 });
  db.close();
});

test("step 3 lets a notice say that an event moved, and keeps the notices and their deliveries", () => {
  const db = openDb(":memory:");
  migrate(db);
  const now = new Date("2026-12-28T06:00:00.000Z");
  const memberId = seedMember(db, now);
  const sessionId = seedSession(db, memberId, now);
  const add = (kind: "host_reply" | "event_changed", detail?: unknown) =>
    addNotice(db, { memberId, kind, planId: null, groupId: null, eventId: "e1", dedupeKey: `${kind}:1`, detail, now });
  const sql = (name: string) => (db.query("SELECT sql FROM sqlite_master WHERE name = ?").get(name) as { sql: string }).sql;
  const [notice, delivery] = [sql("notice"), sql("push_delivery")];
  // As version 2 left the file.
  db.exec("DROP TABLE push_delivery; DROP TABLE notice");
  db.exec(
    notice.replace(", 'event_changed', 'event_called_off'", "").replace(/,\s*--[^\n]*\n\s*--[^\n]*\n\s*detail TEXT CHECK \(.*\)\)/, ""),
  );
  db.exec(delivery);
  expect(sql("notice")).not.toContain("detail");
  db.query(
    `INSERT INTO notice (id, member_id, kind, event_id, dedupe_key, created_at, stale_after, push_state) VALUES ('n1', ?, 'host_reply', 'e1', 'old', ?2, ?2, 'sent')`,
  ).run(memberId, now.toISOString());
  db.query(
    "INSERT INTO device (id, member_id, session_id, platform, expo_token, created_at, last_seen_at) VALUES ('d1', ?, ?, 'ios', 'token', ?3, ?3)",
  ).run(memberId, sessionId, now.toISOString());
  db.query(
    "INSERT INTO push_delivery (id, notice_id, device_id, expo_ticket_id, state, created_at) VALUES ('p1', 'n1', 'd1', 't1', 'ticketed', ?)",
  ).run(now.toISOString());
  db.exec("PRAGMA user_version = 2");
  migrate(db);
  expect(schemaVersion(db)).toBe(STEPS.length);
  expect(db.query("SELECT id, kind, push_state, detail FROM notice").all()).toEqual([
    { id: "n1", kind: "host_reply", push_state: "sent", detail: null },
  ]);
  expect(db.query("SELECT id, notice_id, expo_ticket_id FROM push_delivery").all()).toEqual([
    { id: "p1", notice_id: "n1", expo_ticket_id: "t1" },
  ]);
  expect(add("event_changed", { backOn: true })).not.toBeNull();
  expect(db.query("PRAGMA foreign_key_check").all()).toEqual([]);
  // The deliveries still go with their notice.
  db.exec("DELETE FROM notice WHERE id = 'n1'");
  expect(db.query("SELECT COUNT(*) AS n FROM push_delivery").get()).toEqual({ n: 0 });
  const indexes = db
    .query(
      "SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name IN ('notice', 'push_delivery') AND sql IS NOT NULL ORDER BY name",
    )
    .all();
  expect(indexes).toHaveLength(6);
  migrate(db);
  db.close();
});

test("step 4 lets a host say what the evening is like and how to find them, and keeps the hosts and events", () => {
  const db = openDb(":memory:");
  migrate(db);
  const at = "2026-12-01T00:00:00.000Z";
  putEvent(db, { id: "old", title: "Old", startsAt: "2026-12-31T13:30:00.000Z", venueId: null, organiser: "Board Room Club", at });
  db.exec(
    "UPDATE organiser SET newcomer_note = 'Ask at the door.', skill_level = 'beginner'; UPDATE event SET newcomer_note = 'Tonight only.'",
  );
  // As version 3 left the file.
  const views = ["event_summary", "listable_event", "gone_event"].map((name) => viewSql(db, name)!); // all exist after migrate
  db.exec("DROP VIEW gone_event; DROP VIEW listable_event; DROP VIEW event_summary; ALTER TABLE event DROP COLUMN find_us");
  for (const column of ["find_us_venue_id", "find_us_checked_at", "find_us", "taking_part", "alcohol", "food"]) {
    db.exec(`ALTER TABLE organiser DROP COLUMN ${column}`);
  }
  for (const sql of views) db.exec(sql);
  db.exec("PRAGMA user_version = 3");
  migrate(db);
  expect(schemaVersion(db)).toBe(STEPS.length);
  expect(
    db
      .query(
        "SELECT name, newcomer_note, skill_level, food, alcohol, taking_part, find_us, find_us_checked_at, find_us_venue_id FROM organiser",
      )
      .all(),
  ).toEqual([
    {
      name: "Board Room Club",
      newcomer_note: "Ask at the door.",
      skill_level: "beginner",
      food: null,
      alcohol: null,
      taking_part: null,
      find_us: null,
      find_us_checked_at: null,
      find_us_venue_id: null,
    },
  ]);
  expect(db.query("SELECT id, newcomer_note, find_us FROM event_summary").all()).toEqual([
    { id: "old", newcomer_note: "Tonight only.", find_us: null },
  ]);
  // The same rules as a fresh file has.
  for (const bad of [
    "organiser SET food = 'some'",
    "organiser SET alcohol = 'maybe'",
    "organiser SET taking_part = 'no'",
    "organiser SET find_us = 'The long table'",
    `organiser SET find_us_checked_at = '${at}'`,
    `organiser SET find_us = 'A line about no place', find_us_checked_at = '${at}'`,
    `organiser SET find_us = '${"x".repeat(121)}', find_us_checked_at = '${at}'`,
    "event SET find_us = ''",
  ]) {
    expect(() => db.exec(`UPDATE ${bad}`)).toThrow("CHECK");
  }
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  db.query(
    "UPDATE organiser SET food = 'veg_only', alcohol = 'none', taking_part = 'watch_ok', find_us = 'x', find_us_checked_at = ?, find_us_venue_id = ?",
  ).run(at, venueId);
  expect(() => db.exec("UPDATE organiser SET find_us_venue_id = 'nowhere'")).toThrow("FOREIGN KEY");
  migrate(db);
  db.close();
});

test("a database from before merged events gets the column, on the way through every step", () => {
  const db = openDb(":memory:");
  migrate(db);
  putEvent(db, { id: "old", title: "Old", startsAt: "2026-12-31T13:30:00.000Z", venueId: null, at: "2026-12-01T00:00:00.000Z" });
  db.exec("DROP VIEW gone_event; DROP VIEW listable_event; DROP VIEW event_summary");
  // The old notice table too, so step 3 renames tables with the new view in place.
  const { sql } = db.query("SELECT sql FROM sqlite_master WHERE name = 'notice'").get() as { sql: string };
  db.exec("ALTER TABLE event DROP COLUMN merged_into; DROP TABLE push_delivery; DROP TABLE notice");
  db.exec(sql.replace(", 'event_changed', 'event_called_off'", ""));
  db.exec("PRAGMA user_version = 0");
  migrate(db);
  expect(db.query("SELECT id, merged_into FROM event_summary").all()).toEqual([{ id: "old", merged_into: null }]);
  expect(db.query("SELECT COUNT(*) AS n FROM gone_event").get()).toEqual({ n: 0 });
  db.close();
});
