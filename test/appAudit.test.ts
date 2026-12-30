import { describe, expect, test } from "bun:test";
import { appRoutes } from "../src/app-api/routes/index.js";
import { addNotice } from "../src/social/notices.js";
import { type TestApp, testApp } from "./appHelpers.js";
import { memberSession, type Session } from "./helpers/appFixture.js";
import { seedShow } from "./helpers/socialFixture.js";

/**
 * The S19 audit, for the routes that stay with go-together parked. Every member route that takes an id from the caller refuses
 * another member's id with the same 404 it gives an id that does not exist, while the caller's own id is not a 404. A route that
 * dropped its owner check would answer the foreign id like the own one, and the row for it fails. The table is checked against the
 * route table, so a new id route needs a row.
 */

const CATALOG_ID = /^\/(reels|events|organisers|series)\//;
const NOT_FOUND = { error: { code: "not_found", message: "not found" } };
const MISSING = "01hzzzzzzzzzzzzzzzzzzzzzzz";

interface Call {
  method: string;
  path: string;
  body?: unknown;
}

interface World {
  t: TestApp;
  me: Session;
  other: Session;
}

async function world(): Promise<World> {
  const t = await testApp();
  return { t, me: await memberSession(t, 0), other: await memberSession(t, 1) };
}

interface IdRow {
  method: string;
  pattern: string;
  calls(w: World): Promise<{ own: Call; foreign: Call; missing: Call }>;
}

const ID_ROWS: IdRow[] = [
  {
    method: "DELETE",
    pattern: "/devices/:deviceId",
    calls: async (w) => {
      const deviceOf = async (who: Session, n: number) => {
        const registered = await w.t.call("POST", "/devices", {
          token: who.token,
          body: { expoPushToken: `ExponentPushToken[audit${n}aaaaaaaaaaaaaaaaaaa]`, platform: "android" },
        });
        return ((await registered.json()) as { deviceId: string }).deviceId;
      };
      return {
        own: { method: "DELETE", path: `/devices/${await deviceOf(w.me, 1)}` },
        foreign: { method: "DELETE", path: `/devices/${await deviceOf(w.other, 2)}` },
        missing: { method: "DELETE", path: `/devices/${MISSING}` },
      };
    },
  },
];

const key = (row: { method: string; pattern: string }) => `${row.method} ${row.pattern}`;
const send = (w: World, who: Session, call: Call) =>
  w.t.call(call.method, call.path, { token: who.token, ...(call.body === undefined ? {} : { body: call.body }) });

describe("S19 audit, routes that take an id", () => {
  test("every member route with an id in its path has a row here", async () => {
    const w = await world();
    const withId = appRoutes(w.t.app)
      // Reels, events, organisers and series are the same catalog for every member, and a save, a follow or a click is the
      // caller's own row, keyed by the caller.
      .filter((route) => route.auth === "member" && !CATALOG_ID.test(route.pattern) && route.pattern.includes(":"))
      .map(key);
    expect([...new Set(ID_ROWS.map(key))].sort()).toEqual([...new Set(withId)].sort());
  });

  for (const row of ID_ROWS) {
    test(`${key(row)}: another member's id is the same 404 as an id that is nowhere, and the caller's own is not a 404`, async () => {
      const w = await world();
      const calls = await row.calls(w);
      const foreign = await send(w, w.me, calls.foreign);
      const missing = await send(w, w.me, calls.missing);
      expect([foreign.status, await foreign.clone().json()]).toEqual([404, NOT_FOUND]);
      expect([missing.status, await missing.clone().json()]).toEqual([404, NOT_FOUND]);
      expect(await foreign.text()).toBe(await missing.text());
      // The control: the same request with the caller's own ids is answered, so the 404 above comes from the guard.
      expect((await send(w, w.me, calls.own)).status).not.toBe(404);
    });
  }

  test("notices/read marks only the caller's own notices, whatever id it is given", async () => {
    const w = await world();
    const now = w.t.clock();
    for (const [n, who] of [w.me, w.other, w.other].entries())
      addNotice(w.t.db, { memberId: who.memberId, kind: "no_group", planId: null, groupId: null, dedupeKey: `audit:${n}`, now });
    const notices = (id: string) =>
      w.t.db.query("SELECT id, read_at FROM notice WHERE member_id = ? ORDER BY id").all(id) as { id: string; read_at: string | null }[];
    const theirs = notices(w.other.memberId);
    expect(theirs.length).toBe(2);
    const last = (theirs.at(-1) as { id: string }).id;
    const response = await w.t.call("POST", "/notices/read", { token: w.me.token, body: { upTo: "zzzzzzzzzzzzzzzzzzzzzzzzzz" } });
    expect(response.status).toBe(200);
    expect(notices(w.other.memberId)).toEqual(theirs);
    expect(notices(w.me.memberId).every((n) => n.read_at !== null)).toBe(true);
    // naming the other member's notice id by itself marks nothing of theirs and tells nothing about it
    const named = await w.t.call("POST", "/notices/read", { token: w.me.token, body: { upTo: last } });
    expect(named.status).toBe(200);
    expect(notices(w.other.memberId)).toEqual(theirs);
  });
});

describe("S19 audit, nothing about another member leaves the server", () => {
  test("a location and a batch of counts touch only the caller's own rows, and their answers say nothing about anyone else", async () => {
    const w = await world();
    const locate = (who: Session, lat: number) =>
      w.t.call("PUT", "/me/location", { token: who.token, body: { lat, lng: 78.3908, accuracyM: null } });
    await locate(w.other, 17.4486);
    const theirs = () => w.t.db.query("SELECT * FROM member_location WHERE member_id = ?").all(w.other.memberId);
    const before = theirs();
    expect(before).toHaveLength(1);
    expect(await (await locate(w.me, 17.54)).json()).toEqual({ area: "other" });
    expect(
      await (await w.t.call("POST", "/stats", { token: w.me.token, body: { id: crypto.randomUUID(), views: [], searches: [] } })).text(),
    ).toBe("");
    expect(await (await w.t.call("DELETE", "/me/location", { token: w.me.token })).text()).toBe("");
    expect(theirs()).toEqual(before);
    expect(w.t.db.query("SELECT member_id FROM member_location").all()).toEqual([{ member_id: w.other.memberId }]);
  });

  test("a passport and a removal are the caller's own: the other member's evening is neither shown nor touched", async () => {
    const w = await world();
    seedShow(w.t.db, { id: "ev-past", startsAt: "2026-10-26T13:00:00.000Z" });
    await w.t.call("PUT", "/events/ev-past/attendance", { token: w.other.token });
    expect(await (await w.t.call("GET", "/me/passport", { token: w.me.token })).json()).toEqual({ stamps: [] });
    expect((await w.t.call("DELETE", "/events/ev-past/attendance", { token: w.me.token })).status).toBe(204);
    expect(w.t.db.query("SELECT member_id FROM attendance").all()).toEqual([{ member_id: w.other.memberId }]);
  });

  test("no member route answer or log line names another member by id, phone or name", async () => {
    const w = await world();
    const bodies: string[] = [];
    for (const path of ["/me", "/me/photo", "/me/passport", "/notices", "/reels"]) {
      const response = await w.t.call("GET", path, { token: w.me.token });
      bodies.push(await response.text());
    }
    const otherName = (
      w.t.db.query("SELECT first_name FROM member_private WHERE member_id = ?").get(w.other.memberId) as { first_name: string }
    ).first_name;
    const otherPhoto = (
      w.t.db.query("SELECT photo_key FROM member_private WHERE member_id = ?").get(w.other.memberId) as { photo_key: string }
    ).photo_key;
    for (const secret of [w.other.memberId, w.other.phone, w.other.phone.slice(1), otherName, otherPhoto]) {
      expect([secret, bodies.some((text) => text.includes(secret))]).toEqual([secret, false]);
    }
    const logged = JSON.stringify(w.t.logs);
    expect(w.t.logs.length).toBeGreaterThan(0);
    for (const who of [w.me, w.other]) {
      for (const secret of [who.memberId, who.phone, who.phone.slice(1)])
        expect([secret, logged.includes(secret)]).toEqual([secret, false]);
    }
  });
});
