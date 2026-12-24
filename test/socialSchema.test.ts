import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { migrate } from "../src/migrate.js";
import { eraseMember } from "../src/social/deletion.js";
import { openDb } from "../src/utils/openDb.js";
import { memoryDb } from "./helpers.js";

const SOCIAL_TABLES = [
  "member",
  "auth_session",
  "otp_challenge",
  "otp_early_status",
  "member_private",
  "consent_record",
  "rate_bucket",
  "device",
  "notice",
  "push_delivery",
  "event_save",
  "follow",
  "outbound_click",
  "booking_answer",
  "operator_action",
  "scheduler_lease",
  "ticker_step",
  "alert_sent",
  "ban",
  "ban_pepper_check",
  "reel",
  "reel_save",
  "attendance",
  "review",
  "going_alone",
  "rsvp",
  "view_log",
  "view_salt",
  "search_log",
  "member_location",
];
const NOW = "2026-01-01T00:00:00.000Z";

function schemaSnapshot(db: ReturnType<typeof openDb>): string {
  const rows = db.query("SELECT type, name, sql FROM sqlite_master WHERE sql IS NOT NULL ORDER BY type, name").all();
  return JSON.stringify(rows);
}

function insertMember(db: ReturnType<typeof openDb>, id: string, phone = `+120255501${id.slice(1).padStart(2, "0")}`) {
  db.query("INSERT INTO member (id, state, created_at) VALUES (?, 'active', ?)").run(id, NOW);
  db.query("INSERT INTO member_private (member_id, phone) VALUES (?, ?)").run(id, phone);
}

function insertSession(db: ReturnType<typeof openDb>, id: string, memberId: string) {
  db.query(
    "INSERT INTO auth_session (id, member_id, refresh_hash, created_at, last_used_at, expires_at, chain_started_at) VALUES (?, ?, ?, ?, ?, ?, ?)",
  ).run(id, memberId, `h-${id}`, NOW, NOW, NOW, NOW);
}

describe("social schema", () => {
  test("migrating twice on a fresh database changes nothing", () => {
    const db = memoryDb();
    const first = schemaSnapshot(db);
    migrate(db);
    expect(schemaSnapshot(db)).toBe(first);
    for (const table of SOCIAL_TABLES) {
      expect(db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?").get(table)).not.toBeNull();
    }
  });

  test("a database from before the social tables gains them once and then stays the same", () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "social-schema-"));
    try {
      const file = path.join(dir, "old.sqlite");
      const old = openDb(file);
      migrate(old);
      for (const table of [...SOCIAL_TABLES].reverse()) old.exec(`DROP TABLE ${table}`);
      old.close();

      const db = openDb(file);
      migrate(db);
      const once = schemaSnapshot(db);
      migrate(db);
      expect(schemaSnapshot(db)).toBe(once);
      expect(db.query("SELECT COUNT(*) AS n FROM member").get()).toEqual({ n: 0 });
      db.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("foreign keys are enforced", () => {
    const db = memoryDb();
    expect(() => db.query("INSERT INTO member_private (member_id, phone) VALUES ('nobody', '+12025550101')").run()).toThrow(/FOREIGN KEY/);
    expect(() =>
      db
        .query("INSERT INTO consent_record (id, member_id, notice_version, purpose, given_at) VALUES ('c1', 'nobody', 'v1', 'service', ?)")
        .run(NOW),
    ).toThrow(/FOREIGN KEY/);
  });

  test("erasing a member leaves only the tombstone and its consent", () => {
    const db = memoryDb();
    insertMember(db, "m1");
    insertMember(db, "m2");
    insertSession(db, "s1", "m1");
    db.query(
      "INSERT INTO device (id, member_id, session_id, expo_token, platform, created_at, last_seen_at) VALUES ('d1', 'm1', 's1', 'ExponentPushToken[a]', 'ios', ?, ?)",
    ).run(NOW, NOW);
    db.query("INSERT INTO consent_record (id, member_id, notice_version, purpose, given_at) VALUES ('c1', 'm1', 'v1', 'service', ?)").run(
      NOW,
    );
    expect(eraseMember(db, "m1", { kind: "self" }, new Date(NOW))).toEqual({ ok: true, fileKeys: [] });

    expect(db.query("SELECT * FROM member WHERE id = 'm1'").get()).toEqual({
      id: "m1",
      state: "deleted",
      state_reason: "self",
      created_at: NOW,
      deleted_at: NOW,
    });
    const holding: string[] = [];
    for (const table of SOCIAL_TABLES) {
      const columns = (db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]).map((c) => c.name);
      if (!columns.includes("member_id")) continue;
      const n = (db.query(`SELECT COUNT(*) AS n FROM ${table} WHERE member_id = 'm1'`).get() as { n: number }).n;
      if (n > 0) holding.push(table);
    }
    expect(holding).toEqual(["consent_record"]);
    expect(db.query("SELECT COUNT(*) AS n FROM device").get()).toEqual({ n: 0 });
    // The other member is untouched.
    expect(db.query("SELECT COUNT(*) AS n FROM member_private WHERE member_id = 'm2'").get()).toEqual({ n: 1 });
  });

  test("a deleted session takes its device with it, and a device needs a session", () => {
    const db = memoryDb();
    insertMember(db, "m1");
    insertSession(db, "s1", "m1");
    insertSession(db, "s2", "m1");
    const device =
      "INSERT INTO device (id, member_id, session_id, expo_token, platform, created_at, last_seen_at) VALUES (?, 'm1', ?, ?, 'android', ?, ?)";
    db.query(device).run("d1", "s1", "ExponentPushToken[a]", NOW, NOW);
    db.query(device).run("d2", "s2", "ExponentPushToken[b]", NOW, NOW);
    expect(() => db.query(device).run("d3", null, "ExponentPushToken[c]", NOW, NOW)).toThrow(/NOT NULL/);
    db.query("DELETE FROM auth_session WHERE id = 's1'").run();
    expect(db.query("SELECT id FROM device").all()).toEqual([{ id: "d2" }]);
  });

  test("tables are STRICT: a wrong-typed value is refused, not stored", () => {
    const db = memoryDb();
    insertMember(db, "m1");
    expect(() =>
      db.query("INSERT INTO rate_bucket (bucket_key, window_start, window_seconds, count) VALUES ('k', 'yesterday', 60, 0)").run(),
    ).toThrow(/cannot store TEXT value in INTEGER column/);
    const notStrict = db
      .query(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN (" +
          SOCIAL_TABLES.map(() => "?").join(", ") +
          ") AND sql NOT LIKE '%STRICT%'",
      )
      .all(...SOCIAL_TABLES);
    expect(notStrict).toEqual([]);
  });

  test("checks reject bad values", () => {
    const db = memoryDb();
    insertMember(db, "m1");
    expect(() => insertMember(db, "m2", "+12025550150")).not.toThrow();
    expect(() => db.query("INSERT INTO member_private (member_id, phone) VALUES ('m2', '+12025550150')").run()).toThrow(/UNIQUE/);
    db.query("INSERT INTO member (id, state, created_at) VALUES ('m3', 'active', ?)").run(NOW);
    expect(() => db.query("INSERT INTO member_private (member_id, phone) VALUES ('m3', '9876')").run()).toThrow(/CHECK/);
    expect(() => db.query("INSERT INTO member_private (member_id, phone) VALUES ('m3', NULL)").run()).toThrow(/NOT NULL/);
    expect(() => db.query("INSERT INTO member (id, state, created_at) VALUES ('m7', 'vip', ?)").run(NOW)).toThrow(/CHECK/);
    // A tombstone and only a tombstone has a deletion time.
    expect(() => db.query("INSERT INTO member (id, state, created_at) VALUES ('m8', 'deleted', ?)").run(NOW)).toThrow(/CHECK/);
    expect(() => db.query("INSERT INTO member (id, state, created_at, deleted_at) VALUES ('m9', 'active', ?, ?)").run(NOW, NOW)).toThrow(
      /CHECK/,
    );
    expect(() => db.query("UPDATE member_private SET gender = 'other' WHERE member_id = 'm1'").run()).toThrow(/CHECK/);
    // The contract's women-only rule.
    expect(() => db.query("UPDATE member_private SET gender = 'man', group_kind_pref = 'women_only' WHERE member_id = 'm1'").run()).toThrow(
      /CHECK/,
    );
    db.query("UPDATE member_private SET gender = 'non_binary', group_kind_pref = 'women_only' WHERE member_id = 'm1'").run();
    expect(() =>
      db
        .query(
          "INSERT INTO otp_challenge (id, phone_hash, purpose, code_hmac, created_at, expires_at, delivery_state) VALUES ('o1', 'h', 'sign_in', 'c', ?, ?, 'bounced')",
        )
        .run(NOW, NOW),
    ).toThrow(/CHECK/);
  });

  test("a consent is recorded once per member, notice version and purpose", () => {
    const db = memoryDb();
    insertMember(db, "m1");
    const sql = "INSERT INTO consent_record (id, member_id, notice_version, purpose, given_at) VALUES (?, 'm1', 'v1', 'service', ?)";
    db.query(sql).run("c1", NOW);
    expect(() => db.query(sql).run("c2", NOW)).toThrow(/UNIQUE/);
  });

  test("no table column holds a raw code", () => {
    const db = memoryDb();
    const columns = (db.query("PRAGMA table_info(otp_challenge)").all() as { name: string }[]).map((c) => c.name);
    expect(columns).not.toContain("code");
    expect(columns).not.toContain("phone");
  });
});

describe("M3 tables", () => {
  function seeded() {
    const db = memoryDb();
    insertMember(db, "m1");
    insertMember(db, "m2");
    return db;
  }

  test("a notice is recorded once per milestone, and goes with its member", () => {
    const db = seeded();
    const sql =
      "INSERT INTO notice (id, member_id, kind, plan_id, dedupe_key, created_at, stale_after) VALUES (?, 'm1', 'group_confirmed', 'p1', ?, ?, ?)";
    db.query(sql).run("n1", "plan:p1:group_confirmed", NOW, NOW);
    expect(() => db.query(sql).run("n2", "plan:p1:group_confirmed", NOW, NOW)).toThrow(/UNIQUE/);
    expect(() =>
      db
        .query("INSERT INTO notice (id, member_id, kind, dedupe_key, created_at, stale_after) VALUES ('n3', 'm1', 'gossip', 'k', ?, ?)")
        .run(NOW, NOW),
    ).toThrow(/CHECK/);
    db.query("DELETE FROM notice WHERE id = 'n1'").run();
    expect(db.query("SELECT COUNT(*) AS n FROM notice").get()).toEqual({ n: 0 });
    db.close();
  });

  test("a device token is held once", () => {
    const db = seeded();
    insertSession(db, "s1", "m1");
    insertSession(db, "s2", "m2");
    const sql =
      "INSERT INTO device (id, member_id, session_id, expo_token, platform, created_at, last_seen_at) VALUES (?, ?, ?, 'ExponentPushToken[abc]', 'android', ?, ?)";
    db.query(sql).run("d1", "m1", "s1", NOW, NOW);
    expect(() => db.query(sql).run("d2", "m2", "s2", NOW, NOW)).toThrow(/UNIQUE/);
    db.close();
  });
});

describe("data map", () => {
  const map = fs.readFileSync(path.join(import.meta.dir, "..", "docs", "technical", "data-map.md"), "utf8");
  const mapped = new Set([...map.matchAll(/^\| `([a-z_0-9]+\.[a-z_0-9]+)` \|/gm)].map((m) => m[1] as string));

  test("every column of every social table is in docs/technical/data-map.md", () => {
    const db = memoryDb();
    const actual: string[] = [];
    for (const table of SOCIAL_TABLES) {
      for (const col of db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]) {
        actual.push(`${table}.${col.name}`);
      }
    }
    expect(actual.filter((name) => !mapped.has(name))).toEqual([]);
  });

  test("docs/technical/data-map.md lists no column that is gone", () => {
    const db = memoryDb();
    const actual = new Set<string>();
    for (const table of SOCIAL_TABLES) {
      for (const col of db.query(`PRAGMA table_info(${table})`).all() as { name: string }[]) {
        actual.add(`${table}.${col.name}`);
      }
    }
    expect([...mapped].filter((name) => !actual.has(name))).toEqual([]);
  });
});
