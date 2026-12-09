import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { migrate } from "../src/migrate.js";
import { registerDevice } from "../src/social/devices.js";
import { submitHandle } from "../src/social/handles.js";
import { createMember } from "../src/social/members.js";
import { openDb } from "../src/utils/openDb.js";
import { PHONES } from "./appHelpers.js";
import { seedSession } from "./helpers/socialFixture.js";

/**
 * A handle whose first statement after `BEGIN` is a read, with another process committing a write before the write. A deferred
 * transaction's snapshot is then stale and SQLite answers SQLITE_BUSY at once, without waiting out `busy_timeout`. The other
 * handle commits the moment the read returns.
 */
function writeAfterRead(db: Database, other: Database, table: string): Database {
  return new Proxy(db, {
    get(target, prop) {
      if (prop !== "query") {
        const value = Reflect.get(target, prop, target);
        return typeof value === "function" ? value.bind(target) : value;
      }
      return (sql: string) => {
        const statement = target.query(sql);
        if (!sql.startsWith(`SELECT * FROM ${table}`)) return statement;
        return new Proxy(statement, {
          get(s, key) {
            const value = Reflect.get(s, key, s);
            if (key !== "get") return typeof value === "function" ? value.bind(s) : value;
            return (...args: unknown[]) => {
              const row = s.get(...(args as []));
              try {
                other.run("UPDATE member SET updated_at = ?", [crypto.randomUUID()]);
              } catch {
                // With the write lock already taken the other process waits; here it gives up at once instead.
              }
              return row;
            };
          },
        });
      };
    },
  });
}

test("a handle submit and a device registration hold the write lock from the start, so another process's commit cannot fail them", () => {
  const dir = mkdtempSync(join(tmpdir(), "turnout-race-"));
  try {
    const db = openDb(join(dir, "race.sqlite"));
    migrate(db);
    const other = openDb(join(dir, "race.sqlite"));
    other.run("PRAGMA busy_timeout = 0");
    const now = new Date("2026-11-01T06:00:00.000Z");
    const member = createMember(db, PHONES[0] as string, now);
    const sessionId = seedSession(db, member.id, now);
    expect(submitHandle(writeAfterRead(db, other, "social_handle"), member.id, "instagram", "someone", now, 3)).toBe(true);
    const device = registerDevice(writeAfterRead(db, other, "device"), {
      memberId: member.id,
      sessionId,
      expoToken: "ExponentPushToken[raceraceracerace]",
      platform: "android",
      now,
    });
    expect(device.member_id).toBe(member.id);
    other.close();
    db.close();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
