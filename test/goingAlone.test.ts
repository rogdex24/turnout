import { describe, expect, test } from "bun:test";
import { goingAloneResponseSchema, publicGoingAloneCount } from "@turnout/contract/app/goingAlone";
import { eventDetailSchema } from "@turnout/contract/events";
import type { AdminContext } from "../src/admin/server.js";
import { apiResponse } from "../src/admin/server.js";
import { runTickerPass } from "../src/app-api/index.js";
import { comingAloneForHosts } from "../src/social/adminReads.js";
import { eraseMember } from "../src/social/deletion.js";
import { deleteEndedGoingAlone, setGoingAlone } from "../src/social/goingAlone.js";
import { goingAloneOpen, hostNamesVisible } from "../src/social/model/goingAlone.js";
import { DEFAULT_TUNABLES } from "../src/social/model/tunables.js";
import { siteResponse } from "../src/web/index.js";
import { type TestApp, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { seedMember, seedShow } from "./helpers/socialFixture.js";

const HOUR = 3_600_000;
const at = (t: TestApp, hours: number) => new Date(t.clock().getTime() + hours * HOUR).toISOString();
const rows = (t: TestApp) =>
  t.db.query("SELECT member_id, event_id, tell_host FROM going_alone ORDER BY member_id, event_id").all() as {
    member_id: string;
    event_id: string;
    tell_host: number;
  }[];

async function world() {
  const t = await testApp();
  seedShow(t.db, { id: "ev-soon", title: "Soon", startsAt: at(t, 48) });
  seedShow(t.db, { id: "ev-past", title: "Past", startsAt: at(t, -5) });
  const me = await memberSession(t, 0, { name: "Asha" });
  return { t, me };
}

describe("going alone routes", () => {
  test("PUT marks, a repeat replaces tellHost, GET reads it back, DELETE takes it back", async () => {
    const { t, me } = await world();
    const mine = async () =>
      goingAloneResponseSchema.parse(await (await t.call("GET", "/events/ev-soon/going-alone", { token: me.token })).json()).goingAlone;
    expect(await mine()).toBeNull();
    expect((await t.call("PUT", "/events/ev-soon/going-alone", { token: me.token, body: { tellHost: false } })).status).toBe(204);
    expect((await t.call("PUT", "/events/ev-soon/going-alone", { token: me.token, body: { tellHost: false } })).status).toBe(204);
    expect(await mine()).toEqual({ mine: true, tellHost: false });
    expect((await t.call("PUT", "/events/ev-soon/going-alone", { token: me.token, body: { tellHost: true } })).status).toBe(204);
    expect(await mine()).toEqual({ mine: true, tellHost: true });
    expect(rows(t)).toEqual([{ member_id: me.memberId, event_id: "ev-soon", tell_host: 1 }]);
    expect((await t.call("DELETE", "/events/ev-soon/going-alone", { token: me.token })).status).toBe(204);
    expect((await t.call("DELETE", "/events/ev-soon/going-alone", { token: me.token, body: {} })).status).toBe(204);
    expect(await mine()).toBeNull();
  });

  test("needs a session, a strict body and query, a known event, and an event that has not ended", async () => {
    const { t, me } = await world();
    expect((await t.call("PUT", "/events/ev-soon/going-alone", { body: { tellHost: true } })).status).toBe(401);
    expect((await t.call("GET", "/events/ev-soon/going-alone")).status).toBe(401);
    expect((await t.call("DELETE", "/events/ev-soon/going-alone")).status).toBe(401);
    const put = (body: unknown, path = "/events/ev-soon/going-alone") => t.call("PUT", path, { token: me.token, body });
    expect((await put({})).status).toBe(400);
    expect((await put({ tellHost: "yes" })).status).toBe(400);
    expect((await put({ tellHost: true, firstName: "x" })).status).toBe(400);
    expect((await put({ tellHost: true }, "/events/ev-soon/going-alone?x=1")).status).toBe(400);
    expect((await t.call("DELETE", "/events/ev-soon/going-alone", { token: me.token, body: { tellHost: true } })).status).toBe(400);
    expect((await put({ tellHost: true }, "/events/nope/going-alone")).status).toBe(404);
    expect((await t.call("GET", "/events/nope/going-alone", { token: me.token })).status).toBe(404);
    expect((await t.call("DELETE", "/events/nope/going-alone", { token: me.token })).status).toBe(404);
    // Started 5 h ago with no end time: over after the assumed 3 h.
    const ended = await put({ tellHost: true }, "/events/ev-past/going-alone");
    expect(ended.status).toBe(409);
    expect(((await ended.json()) as { error: { code: string } }).error.code).toBe("outside_window");
    expect(rows(t)).toEqual([]);
  });
});

describe("the public count", () => {
  test("is hidden below two and counts active members only", async () => {
    const { t, me } = await world();
    const count = async () =>
      eventDetailSchema.parse(await siteResponse(t.db, new Request("http://localhost/api/events/ev-soon"), t.clock).json())
        .going_alone_count;
    expect(await count()).toBe(0);
    setGoingAlone(t.db, me.memberId, "ev-soon", false, t.clock());
    expect(await count()).toBe(0);
    const other = seedMember(t.db, t.clock(), { phoneIndex: 1 });
    setGoingAlone(t.db, other, "ev-soon", true, t.clock());
    expect(await count()).toBe(2);
    t.db.query("UPDATE member SET state = 'suspended' WHERE id = ?").run(other);
    expect(await count()).toBe(0);
    expect([0, 1, 2, 7].map(publicGoingAloneCount)).toEqual([0, 0, 2, 7]);
  });
});

describe("erasure and the end of the event", () => {
  test("eraseMember deletes the member's marks", async () => {
    const { t, me } = await world();
    const other = seedMember(t.db, t.clock(), { phoneIndex: 1 });
    setGoingAlone(t.db, me.memberId, "ev-soon", true, t.clock());
    setGoingAlone(t.db, other, "ev-soon", false, t.clock());
    expect(eraseMember(t.db, me.memberId, { kind: "self" }, t.clock())).toMatchObject({ ok: true });
    expect(rows(t)).toEqual([{ member_id: other, event_id: "ev-soon", tell_host: 0 }]);
  });

  test("rows go once the event ends, by the ticker", async () => {
    const { t, me } = await world();
    setGoingAlone(t.db, me.memberId, "ev-soon", true, t.clock());
    // A mark made before the end of an event that has since ended (written directly: the route refuses it now).
    t.db
      .query("INSERT INTO going_alone (member_id, event_id, tell_host, created_at) VALUES (?, 'ev-past', 1, ?)")
      .run(me.memberId, at(t, -6));
    expect((await runTickerPass(t.app, "test")).ran).toBe(true);
    expect(rows(t).map((r) => r.event_id)).toEqual(["ev-soon"]);
    // 48 h to the start plus the assumed 3 h: still on just before, gone just after.
    t.clock.advance(51 * HOUR - 1000);
    expect(deleteEndedGoingAlone(t.db, t.clock())).toBe(0);
    t.clock.advance(1000);
    expect(deleteEndedGoingAlone(t.db, t.clock())).toBe(1);
    expect(rows(t)).toEqual([]);
  });
});

describe("the admin's coming alone page", () => {
  const event = (startsAt: string, endsAt: string | null = null) => ({ startsAt, endsAt, timeKind: "timed" as const });

  test("the window runs from 24 h before the start until the end", () => {
    const start = "2026-11-01T14:00:00.000Z";
    const t = DEFAULT_TUNABLES;
    const visible = (iso: string, end: string | null = null) => hostNamesVisible(event(start, end), new Date(iso), t);
    expect(visible("2026-10-31T13:59:59.000Z")).toBe(false);
    expect(visible("2026-10-31T14:00:00.000Z")).toBe(true);
    expect(visible("2026-11-01T16:59:59.000Z")).toBe(true);
    expect(visible("2026-11-01T17:00:00.000Z")).toBe(false);
    expect(visible("2026-11-01T17:30:00.000Z", "2026-11-01T18:00:00.000Z")).toBe(true);
    expect(goingAloneOpen(event(start), new Date("2026-11-01T17:00:00.000Z"), t)).toBe(false);
  });

  test("lists first names with tell_host only, for events inside the window, through the read-only admin route", async () => {
    const { t, me } = await world();
    seedShow(t.db, { id: "ev-tomorrow", title: "Tomorrow", startsAt: at(t, 20) });
    const quiet = seedMember(t.db, t.clock(), { phoneIndex: 1, name: "Quiet" });
    const ravi = seedMember(t.db, t.clock(), { phoneIndex: 2, name: "Ravi" });
    setGoingAlone(t.db, me.memberId, "ev-tomorrow", true, t.clock());
    setGoingAlone(t.db, quiet, "ev-tomorrow", false, t.clock());
    setGoingAlone(t.db, ravi, "ev-soon", true, t.clock());
    expect(comingAloneForHosts(t.db, t.clock())).toEqual([
      { eventId: "ev-tomorrow", title: "Tomorrow", startsAt: at(t, 20), firstNames: ["Asha"] },
    ]);

    const ctx: AdminContext = {
      read: t.db,
      write: t.db,
      agentRunsDir: "/nonexistent",
      now: () => new Date(Date.parse(at(t, 25))),
      startRun: () => ({ runId: "r", logPath: "x" }),
    };
    // An event that is called off or muted hands out no names: there is no host to tell.
    const gone = (sql: string, back: string) => {
      t.db.exec(sql);
      const events = comingAloneForHosts(t.db, t.clock());
      t.db.exec(back);
      return events;
    };
    expect(gone("UPDATE event SET state = 'delisted' WHERE id = 'ev-tomorrow'", "UPDATE event SET state = 'active'")).toEqual([]);
    expect(
      gone(
        "INSERT INTO mute_rule (id, field, value, created_at) VALUES ('m', 'title', 'Tomorrow', '2026-01-01T00:00:00.000Z')",
        "DELETE FROM mute_rule",
      ),
    ).toEqual([]);
    expect(comingAloneForHosts(t.db, t.clock())).toHaveLength(1);

    const response = await apiResponse(ctx, new Request("http://127.0.0.1:3001/api/coming-alone"));
    expect(response.status).toBe(200);
    // 25 h on: ev-soon (start at 48 h) is inside its window, ev-tomorrow is over.
    expect(await response.json()).toEqual({ events: [{ eventId: "ev-soon", title: "Soon", startsAt: at(t, 48), firstNames: ["Ravi"] }] });
    expect((await apiResponse(ctx, new Request("http://127.0.0.1:3001/api/coming-alone", { method: "POST" }))).status).toBe(405);
  });
});
