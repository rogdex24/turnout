import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { bookingResponseSchema, followsResponseSchema, savedEventsResponseSchema } from "@turnout/contract/app/activity";
import { noticeListResponseSchema } from "@turnout/contract/app/notices";
import { withReferral } from "@turnout/contract/referral";
import { listEvents } from "../src/admin/api.js";
import { createAlerts } from "../src/app-api/alerts.js";
import { sweepRows } from "../src/app-api/housekeeping.js";
import { countSiteView, outboundRedirect, runTickerPass, searchLogResponse } from "../src/app-api/index.js";
import { addMuteRule } from "../src/curation/mute.js";
import { migrate } from "../src/migrate.js";
import { queueEventReminders, queueNewDateNotices } from "../src/social/activity.js";
import { eraseMember } from "../src/social/deletion.js";
import { openDb } from "../src/utils/openDb.js";
import { heldBody, type TestApp, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { seedShow } from "./helpers/socialFixture.js";

const HOUR = 3_600_000;
const at = (t: TestApp, hours: number) => new Date(t.clock().getTime() + hours * HOUR).toISOString();
const BROWSER = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
/** Puts an event on the page of org-1 and of its series: a follow needs a host the member can see. */
const hostOf = (db: Database, eventId: string, seriesId: string | null = null) =>
  db.query("UPDATE event SET organiser_id = 'org-1', series_id = ? WHERE id = ?").run(seriesId, eventId);
/** A booking link opened by a person's browser. */
const go = (path: string, headers: Record<string, string> = {}, method = "GET") =>
  new Request(`http://localhost/go/${path}`, { method, headers: { "user-agent": BROWSER, ...headers } });
const count = (db: Database, sql: string, ...args: string[]) => (db.query(sql).get(...args) as { n: number }).n;

// Every series in these tests belongs to org-1, which is always seeded first.
function seedHost(db: Database, kind: "organiser" | "series", id: string): void {
  const now = "2026-01-01T00:00:00.000Z";
  if (kind === "organiser") {
    db.query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES (?, ?, ?, ?, ?)").run(id, id, id, now, now);
  } else {
    db.query("INSERT INTO series (id, organiser_id, title, created_at, updated_at) VALUES (?, 'org-1', ?, ?, ?)").run(id, id, now, now);
  }
}

async function world(db?: Database) {
  const t = await testApp({ db });
  seedShow(t.db, { id: "ev-soon", title: "Soon", startsAt: at(t, 48) });
  seedShow(t.db, { id: "ev-past", title: "Past", startsAt: at(t, -2) });
  t.db.query("UPDATE event SET booking_url = 'https://tickets.example/' || id").run();
  const me = await memberSession(t, 0);
  return { t, me };
}

describe("saves", () => {
  test("save, list, repeat and unsave; an unknown or past event cannot be saved", async () => {
    const { t, me } = await world();
    const saves = async () => savedEventsResponseSchema.parse(await (await t.call("GET", "/saves", { token: me.token })).json()).saves;
    expect((await t.call("PUT", "/events/ev-soon/save", { token: me.token })).status).toBe(204);
    expect((await t.call("PUT", "/events/ev-soon/save", { token: me.token, body: {} })).status).toBe(204);
    expect(await saves()).toEqual([
      {
        eventId: "ev-soon",
        title: "Soon",
        startsAt: at(t, 48),
        isAllDay: false,
        savedAt: at(t, 0),
        area: expect.any(String),
        category: "comedy",
        venueName: "Hall ev-soon",
      },
    ]);
    expect((await t.call("PUT", "/events/nope/save", { token: me.token })).status).toBe(404);
    // Over, but still listed for its reviews: a save would bring a "did you go?" to someone who only opened an old link.
    seedShow(t.db, { id: "ev-over", title: "Over", startsAt: at(t, -30) });
    expect((await t.call("PUT", "/events/ev-over/save", { token: me.token })).status).toBe(404);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM event_save WHERE event_id = 'ev-over'")).toBe(0);
    // A past event is still listed but drops out of the saves list.
    t.db.query("INSERT INTO event_save (member_id, event_id, created_at) VALUES (?, 'ev-past', ?)").run(me.memberId, at(t, 0));
    expect((await saves()).map((s) => s.eventId)).toEqual(["ev-soon"]);
    expect((await t.call("DELETE", "/events/ev-soon/save", { token: me.token })).status).toBe(204);
    expect(await saves()).toEqual([]);
    expect((await t.call("DELETE", "/events/nope/save", { token: me.token })).status).toBe(404);
  });

  test("needs a session and refuses a query or a body", async () => {
    const { t, me } = await world();
    expect((await t.call("PUT", "/events/ev-soon/save")).status).toBe(401);
    expect((await t.call("GET", "/saves")).status).toBe(401);
    expect((await t.call("PUT", "/events/ev-soon/save?x=1", { token: me.token })).status).toBe(400);
    expect((await t.call("PUT", "/events/ev-soon/save", { token: me.token, body: { saved: true } })).status).toBe(400);
    expect((await t.call("GET", "/saves?after=x", { token: me.token })).status).toBe(400);
  });
});

describe("follows", () => {
  test("a host or a series with no listed event cannot be followed, as it has no page, and can still be unfollowed", async () => {
    const { t, me } = await world();
    seedHost(t.db, "organiser", "org-1");
    seedHost(t.db, "series", "ser-1");
    const paths = ["/organisers/org-1/follow", "/series/ser-1/follow"];
    const all = async (method: string) => Promise.all(paths.map(async (path) => (await t.call(method, path, { token: me.token })).status));
    const follows = () => count(t.db, "SELECT COUNT(*) AS n FROM follow");
    expect(await all("PUT")).toEqual([404, 404]);
    hostOf(t.db, "ev-past", "ser-1");
    expect(await all("PUT")).toEqual([204, 204]);
    expect(follows()).toBe(2);
    t.db.query("UPDATE event SET state = 'delisted' WHERE id = 'ev-past'").run();
    expect(await all("PUT")).toEqual([404, 404]);
    expect(await all("DELETE")).toEqual([204, 204]);
    expect(follows()).toBe(0);
  });

  test("follow and unfollow an organiser or a series; an unknown one is a 404; each follow carries its name", async () => {
    const { t, me } = await world();
    seedHost(t.db, "organiser", "org-1");
    seedHost(t.db, "series", "ser-1");
    t.db.query("UPDATE organiser SET name = 'Board Room Club' WHERE id = 'org-1'").run();
    t.db.query("UPDATE series SET title = 'Saturday games' WHERE id = 'ser-1'").run();
    hostOf(t.db, "ev-soon", "ser-1");
    const follows = async () => followsResponseSchema.parse(await (await t.call("GET", "/follows", { token: me.token })).json()).follows;
    expect((await t.call("PUT", "/organisers/org-1/follow", { token: me.token })).status).toBe(204);
    t.clock.advance(1000);
    expect((await t.call("PUT", "/series/ser-1/follow", { token: me.token })).status).toBe(204);
    expect((await t.call("PUT", "/series/ser-1/follow", { token: me.token })).status).toBe(204);
    expect(await follows()).toEqual([
      { kind: "series", id: "ser-1", name: "Saturday games", followedAt: at(t, 0) },
      { kind: "organiser", id: "org-1", name: "Board Room Club", followedAt: new Date(t.clock().getTime() - 1000).toISOString() },
    ]);
    expect((await t.call("PUT", "/organisers/nope/follow", { token: me.token })).status).toBe(404);
    expect((await t.call("PUT", "/series/org-1/follow", { token: me.token })).status).toBe(404);
    expect((await t.call("DELETE", "/organisers/org-1/follow", { token: me.token })).status).toBe(204);
    expect((await follows()).map((f) => f.id)).toEqual(["ser-1"]);
    expect((await t.call("PUT", "/organisers/org-1/follow", { token: me.token, body: { x: 1 } })).status).toBe(400);
    expect((await t.call("GET", "/follows")).status).toBe(401);
  });

  test("a follow row names exactly one target", async () => {
    const { t, me } = await world();
    seedHost(t.db, "organiser", "org-1");
    seedHost(t.db, "series", "ser-1");
    const insert = (o: string | null, s: string | null) =>
      t.db
        .query("INSERT INTO follow (member_id, organiser_id, series_id, created_at) VALUES (?, ?, ?, ?)")
        .run(me.memberId, o, s, at(t, 0));
    expect(() => insert("org-1", "ser-1")).toThrow();
    expect(() => insert(null, null)).toThrow();
  });
});

describe("outbound clicks", () => {
  test("the app records a click with a ref code; an unlisted event or a bad body is refused", async () => {
    const { t, me } = await world();
    expect((await t.call("POST", "/events/ev-soon/click", { token: me.token, body: { refCode: "ig-reel_1" } })).status).toBe(204);
    expect((await t.call("POST", "/events/ev-soon/click", { token: me.token, body: {} })).status).toBe(204);
    expect(t.db.query("SELECT event_id, member_id, anon_id, channel, ref_code, at FROM outbound_click ORDER BY id").all()).toEqual([
      { event_id: "ev-soon", member_id: me.memberId, anon_id: null, channel: "app", ref_code: "ig-reel_1", at: at(t, 0) },
      { event_id: "ev-soon", member_id: me.memberId, anon_id: null, channel: "app", ref_code: null, at: at(t, 0) },
    ]);
    expect((await t.call("POST", "/events/nope/click", { token: me.token, body: {} })).status).toBe(404);
    expect((await t.call("POST", "/events/ev-soon/click", { token: me.token, body: { refCode: "bad code" } })).status).toBe(400);
    expect((await t.call("POST", "/events/ev-soon/click", { token: me.token, body: { member: "x" } })).status).toBe(400);
    expect((await t.call("POST", "/events/ev-soon/click", { body: {} })).status).toBe(401);
  });

  test("/go/:eventId counts the click under a random visitor id and redirects to the booking link", async () => {
    const { t } = await world();
    const first = outboundRedirect(t.app, go("ev-soon?ref=partner1"), null);
    expect(first.status).toBe(302);
    // The host sees us as the source in their own numbers.
    expect(first.headers.get("location")).toBe("https://tickets.example/ev-soon?utm_source=turnout&utm_medium=referral");
    const cookie = first.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(/^turnout_anon=[0-9a-f-]{36}; Path=\/go; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax$/);
    const anon = cookie.split(";")[0] as string;
    const again = outboundRedirect(t.app, go("ev-soon/?ref=no%20good", { cookie: anon }), null);
    expect(again.status).toBe(302);
    expect(again.headers.get("set-cookie")).toBeNull();
    const rows = t.db.query("SELECT member_id, anon_id, channel, ref_code FROM outbound_click ORDER BY id").all();
    const anonId = anon.split("=")[1];
    expect(rows).toEqual([
      { member_id: null, anon_id: anonId, channel: "web", ref_code: "partner1" },
      { member_id: null, anon_id: anonId, channel: "web", ref_code: null },
    ]);
  });

  test("a member past 60 taps in an hour gets the same answer and is not counted, until the next hour", async () => {
    const { t, me } = await world();
    const tap = () => t.call("POST", "/events/ev-soon/click", { token: me.token, body: {} });
    for (let i = 0; i < 65; i++) expect((await tap()).status).toBe(204);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM outbound_click")).toBe(60);
    expect((await t.call("POST", "/events/nope/click", { token: me.token, body: {} })).status).toBe(404);
    t.clock.advance(HOUR);
    const { accessToken } = await t.signIn(me.phone);
    await t.call("POST", "/events/ev-soon/click", { token: accessToken, body: {} });
    expect(count(t.db, "SELECT COUNT(*) AS n FROM outbound_click")).toBe(61);
  });

  test("/go counts at most 100 taps on one event from one address a day, and still redirects", async () => {
    const { t } = await world();
    const from = (ip: string) => outboundRedirect(t.app, go("ev-soon", { "x-forwarded-for": ip }), "127.0.0.1").status;
    for (let i = 0; i < 105; i++) expect(from("203.0.113.7")).toBe(302);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM outbound_click")).toBe(100);
    expect(from("203.0.113.8")).toBe(302);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM outbound_click")).toBe(101);
    expect(t.alerts.sent).toEqual([]);
  });

  test("a click, a view or a map search that cannot be written holds nothing up: the redirect goes out and the operator is told", async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "go-"));
    try {
      const file = path.join(dir, "app.sqlite");
      const other = openDb(file);
      migrate(other);
      const { t } = await world(openDb(file));
      const alerts: string[] = [];
      // The real alerts: they write to the locked database too.
      const write = (line: string) => alerts.push(line);
      t.app.alerts = createAlerts({ db: t.db, now: t.clock, fetch: async () => new Response(), webhookUrl: null, write });
      other.exec("BEGIN IMMEDIATE");
      const started = performance.now();
      const response = outboundRedirect(t.app, go("ev-soon"), "127.0.0.1");
      countSiteView(t.app, go("ev-soon"), "127.0.0.1", "event", "ev-soon");
      const headers = { "user-agent": BROWSER, "sec-fetch-site": "same-origin" };
      const body = JSON.stringify({ id: crypto.randomUUID(), text: "trek", results: 0, openedEventId: null });
      const search = new Request("http://localhost/api/search-log", { method: "POST", headers, body });
      expect((await searchLogResponse(t.app, search, "127.0.0.1")).status).toBe(500);
      expect(performance.now() - started).toBeLessThan(2000);
      expect([response.status, response.headers.get("location")?.split("?")[0]]).toEqual([302, "https://tickets.example/ev-soon"]);
      expect(t.logs.slice(-3)).toMatchObject([
        { route: "go", status: 500, code: "SQLITE_BUSY" },
        { route: "site-view", status: 500, code: "SQLITE_BUSY" },
        { route: "search-log", status: 500, code: "SQLITE_BUSY" },
      ]);
      expect(alerts).toHaveLength(3);
      expect(alerts[0]).toContain("site_stats go");
      other.exec("ROLLBACK");
      // Every other write still waits its five seconds.
      expect(t.db.query("PRAGMA busy_timeout").get()).toEqual({ timeout: 5000 });
      outboundRedirect(t.app, go("ev-soon"), "127.0.0.1");
      expect(count(t.db, "SELECT COUNT(*) AS n FROM outbound_click")).toBe(1);
      for (const db of [other, t.db]) db.close();
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  test("a tap's time cannot be matched to a member: its log line names nobody, and it is the time the tap was in", async () => {
    const { t, me } = await world();
    await t.call("GET", "/me", { token: me.token });
    expect(t.logs.at(-1)?.member).toMatch(/^[0-9a-f]{12}$/);
    const rawBody = heldBody("{}", () => t.clock.advance(60_000));
    expect((await t.call("POST", "/events/ev-soon/click", { token: me.token, rawBody })).status).toBe(204);
    expect(t.logs.at(-1)).toMatchObject({ route: "/events/:eventId/click", status: 204, member: undefined });
    expect(t.db.query("SELECT at FROM outbound_click").all()).toEqual([{ at: at(t, 0) }]);
  });

  test("a bot, a request with no user agent, a prefetch, an image, a fetch, a frame and a HEAD get the redirect, with no click and no cookie", async () => {
    const { t } = await world();
    const requests = [
      go("ev-soon", { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" }),
      go("ev-soon", { "user-agent": "WhatsApp/2.23.20.0 A" }),
      go("ev-soon", { "user-agent": "" }),
      go("ev-soon", { "sec-purpose": "prefetch" }),
      go("ev-soon", { "sec-fetch-mode": "no-cors" }),
      go("ev-soon", { "sec-fetch-mode": "cors" }),
      go("ev-soon", { "sec-fetch-mode": "navigate", "sec-fetch-dest": "iframe" }),
      go("ev-soon", {}, "HEAD"),
    ];
    for (const request of requests) {
      const response = outboundRedirect(t.app, request, null);
      expect(response.status).toBe(302);
      expect(response.headers.get("location")).toStartWith("https://tickets.example/ev-soon?utm_source=turnout");
      expect(response.headers.get("set-cookie")).toBeNull();
    }
    expect(outboundRedirect(t.app, go("nope", {}, "HEAD"), null).status).toBe(404);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM outbound_click")).toBe(0);
    outboundRedirect(t.app, go("ev-soon", { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" }), null);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM outbound_click")).toBe(1);
  });

  test("/go refuses an unknown event, an event with no web link, and a write method, and records nothing", async () => {
    const { t } = await world();
    t.db.query("UPDATE event SET booking_url = 'javascript:alert(1)' WHERE id = 'ev-soon'").run();
    expect(outboundRedirect(t.app, go("ev-soon"), null).status).toBe(404);
    expect(outboundRedirect(t.app, go("nope"), null).status).toBe(404);
    expect(outboundRedirect(t.app, go("ev-past", {}, "POST"), null).status).toBe(405);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM outbound_click")).toBe(0);
  });
});

describe("the booking redirect", () => {
  test("percent-encodes a link with characters a header cannot carry", async () => {
    const { t } = await world();
    t.db.query("UPDATE event SET booking_url = 'https://tickets.example/jazz-•-தமிழ்?d=1' WHERE id = 'ev-soon'").run();
    const response = outboundRedirect(t.app, go("ev-soon"), null);
    expect(response.headers.get("location")).toBe(
      `https://tickets.example/jazz-%E2%80%A2-${encodeURIComponent("தமிழ்")}?d=1&utm_source=turnout&utm_medium=referral`,
    );
  });
});

describe("booking answers", () => {
  test("asks after a tap, remembers a yes, and asks again only when a tap follows a not yet", async () => {
    const { t, me } = await world();
    const other = await memberSession(t, 1);
    const state = async (token = me.token) =>
      bookingResponseSchema.parse(await (await t.call("GET", "/events/ev-soon/booking", { token })).json()).state;
    const tap = () => t.call("POST", "/events/ev-soon/click", { token: me.token, body: {} });
    const answer = (booked: boolean) => t.call("PUT", "/events/ev-soon/booking", { token: me.token, body: { booked } });

    expect(await state()).toBe("none");
    await tap();
    expect(await state()).toBe("ask");
    expect(await state(other.token)).toBe("none");

    t.clock.advance(60_000);
    expect((await answer(false)).status).toBe(204);
    expect(await state()).toBe("none");
    t.clock.advance(60_000);
    await tap();
    expect(await state()).toBe("ask");

    expect((await answer(true)).status).toBe(204);
    expect((await answer(true)).status).toBe(204);
    t.clock.advance(60_000);
    await tap(); // back to the booking page to look at the ticket
    expect(await state()).toBe("booked");
    expect(t.db.query("SELECT member_id, event_id, is_booked FROM booking_answer").all()).toEqual([
      { member_id: me.memberId, event_id: "ev-soon", is_booked: 1 },
    ]);
  });

  test("a yes can be taken back after the event stops being listed", async () => {
    const { t, me } = await world();
    const answer = (booked: boolean) => t.call("PUT", "/events/ev-soon/booking", { token: me.token, body: { booked } });
    await answer(true);
    t.db.query("UPDATE event SET state = 'delisted' WHERE id = 'ev-soon'").run();
    expect((await answer(true)).status).toBe(404);
    expect((await answer(false)).status).toBe(204);
    expect(count(t.db, "SELECT is_booked AS n FROM booking_answer")).toBe(0);
  });

  test("needs a session, a strict body and query, and a listed event", async () => {
    const { t, me } = await world();
    const put = (body: unknown, path = "/events/ev-soon/booking") => t.call("PUT", path, { token: me.token, body });
    expect((await t.call("PUT", "/events/ev-soon/booking", { body: { booked: true } })).status).toBe(401);
    expect((await put({})).status).toBe(400);
    expect((await put({ booked: 1 })).status).toBe(400);
    expect((await put({ booked: true, amount: 499 })).status).toBe(400);
    expect((await put({ booked: true }, "/events/ev-soon/booking?x=1")).status).toBe(400);
    expect((await put({ booked: true }, "/events/nope/booking")).status).toBe(404);
    expect((await t.call("GET", "/events/nope/booking", { token: me.token })).status).toBe(404);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM booking_answer")).toBe(0);
  });

  test("the admin's event list counts the taps and the people who said they booked", async () => {
    const { t, me } = await world();
    const other = await memberSession(t, 1);
    for (const token of [me.token, me.token, other.token]) await t.call("POST", "/events/ev-soon/click", { token, body: {} });
    outboundRedirect(t.app, go("ev-soon"), null);
    await t.call("PUT", "/events/ev-soon/booking", { token: me.token, body: { booked: true } });
    await t.call("PUT", "/events/ev-soon/booking", { token: other.token, body: { booked: false } });
    const { events } = listEvents(t.db, new URLSearchParams());
    expect(events.find((e) => e.id === "ev-soon")).toMatchObject({ bookTaps: 4, saidBooked: 1 });
    expect(events.find((e) => e.id === "ev-past")).toMatchObject({ bookTaps: 0, saidBooked: 0 });
  });
});

describe("withReferral", () => {
  const TAG = "utm_source=turnout&utm_medium=referral";
  test.each([
    ["https://a.example/e", `https://a.example/e?${TAG}`],
    ["https://a.example/e?id=1", `https://a.example/e?id=1&${TAG}`],
    ["https://a.example/e?", `https://a.example/e?${TAG}`],
    ["https://a.example/e?id=1#buy", `https://a.example/e?id=1&${TAG}#buy`],
    ["https://a.example/e?utm_source=host", "https://a.example/e?utm_source=host"],
    ["https://www.instagram.com/some.host/", "https://www.instagram.com/some.host/"],
  ])("%s", (link, tagged) => {
    expect(withReferral(link)).toBe(tagged);
    expect(withReferral(tagged)).toBe(tagged);
  });
});

/** A clock's moment that tries to write from another connection each time it is read, as a sync in its own process would. */
class Interrupting extends Date {
  constructor(
    at: string,
    private readonly write: () => void,
  ) {
    super(at);
  }
  override getTime(): number {
    this.write();
    return super.getTime();
  }
  override toISOString(): string {
    this.write();
    return super.toISOString();
  }
}

test("a write by another process between a notice pass's read and its first write does not fail the pass", async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "notice-pass-"));
  try {
    const file = path.join(dir, "a.sqlite");
    const db = openDb(file);
    migrate(db);
    const t = await testApp({ db });
    const me = await memberSession(t, 0);
    seedShow(db, { id: "soon", startsAt: "2026-10-27T18:00:00.000Z" });
    db.query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES ('org', 'Lamp Club', 'lamp-club', ?1, ?1)").run(
      "2026-10-01T00:00:00.000Z",
    );
    db.query("UPDATE event SET organiser_id = 'org', created_at = '2026-10-26T00:00:00.000Z'").run();
    db.query("INSERT INTO follow (member_id, organiser_id, created_at) VALUES (?, 'org', '2026-10-25T00:00:00.000Z')").run(me.memberId);
    db.query("INSERT INTO event_save (member_id, event_id, created_at) VALUES (?, 'soon', '2026-10-25T00:00:00.000Z')").run(me.memberId);
    const other = openDb(file);
    other.exec("PRAGMA busy_timeout = 0");
    for (const pass of [queueEventReminders, queueNewDateNotices]) {
      let refused = 0;
      const now = new Interrupting("2026-10-27T06:00:00.000Z", () => {
        try {
          other.exec("UPDATE venue SET updated_at = updated_at || ''");
        } catch {
          refused++; // the pass holds the write lock
        }
      });
      expect(pass(db, now)).toBe(1);
      expect(refused).toBeGreaterThan(0);
    }
    other.close();
    db.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("guide notices", () => {
  test("a saved event gets one reminder when it comes within the window, and the ticker pass pushes it", async () => {
    const { t, me } = await world();
    await t.call("PUT", "/events/ev-soon/save", { token: me.token });
    expect(queueEventReminders(t.db, t.clock())).toBe(0); // 48 hours out
    t.clock.advance(25 * HOUR); // 23 hours out
    expect(queueEventReminders(t.db, t.clock())).toBe(1);
    expect(queueEventReminders(t.db, t.clock())).toBe(0);
    // The access token from before the jump has run out.
    const { accessToken } = await t.signIn(me.phone);
    const { notices } = noticeListResponseSchema.parse(await (await t.call("GET", "/notices", { token: accessToken })).json());
    expect(notices).toMatchObject([{ kind: "event_reminder", eventId: "ev-soon", planId: null, groupId: null }]);
    expect((await runTickerPass(t.app, "test")).ran).toBe(true);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM notice WHERE kind = 'event_reminder'")).toBe(1);
    expect(t.db.query("SELECT ok_at FROM ticker_step WHERE step = 'event-reminders'").get()).toEqual({ ok_at: t.clock().toISOString() });
  });

  test("a save made inside the window, a delisted event and a started event get no reminder", async () => {
    const { t, me } = await world();
    seedShow(t.db, { id: "ev-tonight", startsAt: at(t, 5) });
    seedShow(t.db, { id: "ev-gone", startsAt: at(t, 30) });
    for (const id of ["ev-tonight", "ev-gone", "ev-soon"]) await t.call("PUT", `/events/${id}/save`, { token: me.token });
    expect(t.db.query("SELECT event_id FROM event_save WHERE reminded_at IS NOT NULL").all()).toEqual([{ event_id: "ev-tonight" }]);
    t.db.query("UPDATE event SET state = 'delisted' WHERE id = 'ev-gone'").run();
    t.clock.advance(10 * HOUR); // ev-gone is 20 hours out, ev-soon 38
    expect(queueEventReminders(t.db, t.clock())).toBe(0);
    t.clock.advance(39 * HOUR); // ev-soon has started
    expect(queueEventReminders(t.db, t.clock())).toBe(0);
  });

  test("a new date from a followed organiser or series notifies once, also when both are followed", async () => {
    const { t, me } = await world();
    const other = await memberSession(t, 1);
    seedHost(t.db, "organiser", "org-1");
    seedHost(t.db, "series", "ser-1");
    // ev-soon was there before the follow: not new.
    hostOf(t.db, "ev-soon", "ser-1");
    await t.call("PUT", "/organisers/org-1/follow", { token: me.token });
    await t.call("PUT", "/series/ser-1/follow", { token: me.token });
    await t.call("PUT", "/series/ser-1/follow", { token: other.token });
    expect(queueNewDateNotices(t.db, t.clock())).toBe(0);
    t.clock.advance(HOUR);
    seedShow(t.db, { id: "ev-new", startsAt: at(t, 72) });
    t.db.query("UPDATE event SET organiser_id = 'org-1', series_id = 'ser-1', created_at = ? WHERE id = 'ev-new'").run(at(t, 0));
    expect(queueNewDateNotices(t.db, t.clock())).toBe(2);
    expect(queueNewDateNotices(t.db, t.clock())).toBe(0);
    expect(t.db.query("SELECT member_id, event_id FROM notice WHERE kind = 'new_date_from_followed' ORDER BY member_id").all()).toEqual(
      [me.memberId, other.memberId].sort().map((member_id) => ({ member_id, event_id: "ev-new" })),
    );
  });

  test("a muted or cancelled event sends no reminder and no new date; one with only a date sends both the day before", async () => {
    const { t, me } = await world();
    seedHost(t.db, "organiser", "org-1");
    hostOf(t.db, "ev-soon");
    await t.call("PUT", "/organisers/org-1/follow", { token: me.token });
    t.clock.advance(60_000);
    // It is 11:31 IST on the 27th, and the event with only a date is stored at the start of the 29th.
    for (const id of ["ev-muted", "ev-cancelled", "ev-day"]) {
      const day = id === "ev-day";
      seedShow(t.db, { id, title: id, startsAt: day ? "2026-10-28T18:30:00.000Z" : at(t, 30), timeKind: day ? "date-only" : "timed" });
      hostOf(t.db, id);
      t.db.query("UPDATE event SET created_at = ? WHERE id = ?").run(at(t, 0), id);
      expect((await t.call("PUT", `/events/${id}/save`, { token: me.token })).status).toBe(204);
    }
    addMuteRule(t.db, "title", "ev-muted");
    t.db.exec("UPDATE event SET state = 'cancelled' WHERE id = 'ev-cancelled'");
    t.clock.advance(13 * HOUR);
    expect([queueNewDateNotices(t.db, t.clock()), queueEventReminders(t.db, t.clock())]).toEqual([1, 1]);
    expect(t.db.query("SELECT DISTINCT event_id AS id FROM notice").all()).toEqual([{ id: "ev-day" }]);
  });

  test("a new date months ahead is not told again once its notice is swept", async () => {
    const { t, me } = await world();
    seedHost(t.db, "organiser", "org-1");
    hostOf(t.db, "ev-soon");
    await t.call("PUT", "/organisers/org-1/follow", { token: me.token });
    t.clock.advance(HOUR);
    seedShow(t.db, { id: "ev-far", startsAt: at(t, 24 * 60) });
    hostOf(t.db, "ev-far");
    t.db.query("UPDATE event SET created_at = ? WHERE id = 'ev-far'").run(at(t, 0));
    const notices = () => count(t.db, "SELECT COUNT(*) AS n FROM notice WHERE kind = 'new_date_from_followed'");
    const { noticeRetentionDays, session, review } = t.app.config.tunables;
    // One pass a day, each after the sweep, for longer than a notice is kept.
    let written = 0;
    for (let day = 0; day <= noticeRetentionDays + 1; day++) {
      sweepRows(t.db, t.clock(), session.revokedRetentionDays, noticeRetentionDays);
      written += queueNewDateNotices(t.db, t.clock());
      t.clock.advance(24 * HOUR);
    }
    expect(written).toBe(1);
    expect(notices()).toBe(0);
    // The review request leans on its notice row too, so its window has to close before the row can go.
    expect(review.windowDays).toBeLessThan(noticeRetentionDays);
  });
});

describe("erasure", () => {
  test("removes saves, follows and booking answers and keeps clicks with no member", async () => {
    const { t, me } = await world();
    seedHost(t.db, "organiser", "org-1");
    hostOf(t.db, "ev-soon");
    await t.call("PUT", "/events/ev-soon/save", { token: me.token });
    await t.call("PUT", "/organisers/org-1/follow", { token: me.token });
    await t.call("POST", "/events/ev-soon/click", { token: me.token, body: {} });
    await t.call("PUT", "/events/ev-soon/booking", { token: me.token, body: { booked: true } });
    expect(eraseMember(t.db, me.memberId, { kind: "self" }, t.clock())).toMatchObject({ ok: true });
    expect(count(t.db, "SELECT COUNT(*) AS n FROM event_save")).toBe(0);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM follow")).toBe(0);
    expect(count(t.db, "SELECT COUNT(*) AS n FROM booking_answer")).toBe(0);
    expect(t.db.query("SELECT event_id, member_id FROM outbound_click").all()).toEqual([{ event_id: "ev-soon", member_id: null }]);
  });
});
