import { describe, expect, test } from "bun:test";
import { createHash } from "node:crypto";
import type { SearchLog, View } from "@turnout/contract/app/stats";
import { countSiteView, searchLogResponse } from "../src/app-api/index.js";
import { addReel } from "../src/social/reels.js";
import { deletePastSalts } from "../src/social/stats.js";
import { siteResponse } from "../src/web/index.js";
import { heldBody, indianMobile, type TestApp, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { seedShow } from "./helpers/socialFixture.js";

const HOUR = 3_600_000;
const BROWSER = "Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Mobile Safari/537.36";
const GOOGLEBOT = "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)";
const SEARCH_ID = "3f0f8a52-7c1f-4a52-9f0e-2f4f7f0f5a11";

const search = (changes: Partial<SearchLog> = {}): SearchLog => ({
  id: SEARCH_ID,
  text: "trek",
  results: 0,
  openedEventId: null,
  ...changes,
});
const all = (t: TestApp, sql: string) => t.db.query(sql).all() as Record<string, unknown>[];
const views = (t: TestApp) => all(t, "SELECT * FROM view_log ORDER BY day, kind, target_id, source, viewer");
const searches = (t: TestApp) => all(t, "SELECT * FROM search_log ORDER BY at, id");
/** People and opens as the admin will count them: a person is one per day, whatever sources they came from. */
const totals = (t: TestApp, kind: string, id: string) =>
  t.db
    .query(
      `SELECT SUM(people) AS people, SUM(opens) AS opens FROM (
         SELECT COUNT(DISTINCT viewer) AS people, SUM(n) AS opens FROM view_log WHERE kind = ? AND target_id = ? GROUP BY day)`,
    )
    .get(kind, id);

async function world(env: Record<string, string> = {}) {
  const t = await testApp({ env });
  const at = t.clock().toISOString();
  seedShow(t.db, { id: "ev-1", title: "Jazz night", startsAt: new Date(t.clock().getTime() + 48 * HOUR).toISOString() });
  t.db
    .query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES ('org-1', 'Board Room Club', 'board-room', ?, ?)")
    .run(at, at);
  t.db.query("UPDATE organiser SET website = 'https://club.example', instagram = 'boardroom' WHERE id = 'org-1'").run();
  t.db.query("UPDATE event SET organiser_id = 'org-1', booking_url = 'https://tickets.example/ev-1' WHERE id = 'ev-1'").run();
  t.db.query("INSERT INTO reel (id, event_id, source, shortcode, created_at) VALUES ('reel-1', 'ev-1', 'instagram', 'AAAA1', ?)").run(at);
  const me = await memberSession(t, 0);
  const send = (batch: { id?: string; views?: View[]; searches?: SearchLog[] }, token = me.token) =>
    t.call("POST", "/stats", { token, body: { id: crypto.randomUUID(), views: [], searches: [], ...batch } });
  return { t, me, send };
}

const eventView: View = { kind: "event", id: "ev-1", source: "home" };

describe("POST /stats, views", () => {
  test("one person is counted once a day: two opens the same day are 1 person and 2 opens, the next day is another", async () => {
    const { t, me, send } = await world();
    expect((await send({ views: [eventView] })).status).toBe(204);
    expect((await send({ views: [eventView] })).status).toBe(204);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 1, opens: 2 });
    // The same person from a reel is still one person.
    await send({ views: [{ ...eventView, source: "reel" }] });
    expect(totals(t, "event", "ev-1")).toEqual({ people: 1, opens: 3 });
    const other = await memberSession(t, 1);
    await send({ views: [eventView] }, other.token);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 2, opens: 4 });
    t.clock.advance(24 * HOUR);
    const { accessToken } = await t.signIn(me.phone);
    await send({ views: [eventView] }, accessToken);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 3, opens: 5 });
  });

  test("a batch sent again under its id counts once, on the same day and after midnight", async () => {
    const { t, me, send } = await world();
    const batch = { id: crypto.randomUUID(), views: [eventView], searches: [search()] };
    expect((await send(batch)).status).toBe(204);
    expect((await send(batch)).status).toBe(204);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 1, opens: 1 });
    t.clock.advance(24 * HOUR);
    const { accessToken } = await t.signIn(me.phone);
    expect((await send(batch, accessToken)).status).toBe(204);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 1, opens: 1 });
    // The id is the member's own: the same one from somebody else is another batch.
    const other = await memberSession(t, 1);
    await send(batch, other.token);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 2, opens: 2 });
    expect(JSON.stringify(all(t, "SELECT * FROM rate_bucket"))).not.toContain(me.memberId);
  });

  test("a batch that could not be written is not marked as counted, so it counts when it comes again", async () => {
    const { t, send } = await world();
    const batch = { id: crypto.randomUUID(), views: [eventView] };
    t.db.exec("CREATE TRIGGER refuse BEFORE INSERT ON view_log BEGIN SELECT RAISE(ABORT, 'full'); END");
    expect((await send(batch)).status).toBe(500);
    t.db.exec("DROP TRIGGER refuse");
    expect((await send(batch)).status).toBe(204);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 1, opens: 1 });
  });

  test("every kind is kept against its own table, and a target that does not exist is skipped without losing the batch", async () => {
    const { t, send } = await world();
    const batch: View[] = [
      eventView,
      { kind: "event", id: "gone", source: "home" },
      // A real id of the wrong kind is not a target either.
      { kind: "host", id: "ev-1", source: "event" },
      { kind: "host", id: "org-1", source: "event" },
      { kind: "host_website", id: "org-1", source: "host" },
      { kind: "host_instagram", id: "org-1", source: "host" },
      { kind: "reel_seen", id: "reel-1", source: "reel" },
      { kind: "reel_watched", id: "reel-1", source: "reel" },
    ];
    expect((await send({ views: batch })).status).toBe(204);
    expect(views(t).map((row) => `${row.kind} ${row.target_id} ${row.n}`)).toEqual([
      "event ev-1 1",
      "host org-1 1",
      "host_instagram org-1 1",
      "host_website org-1 1",
      "reel_seen reel-1 1",
      "reel_watched reel-1 1",
    ]);
  });

  test("a view of what we do not show adds nothing: an unlisted event, a host with none, a link the host does not have, a reel taken down", async () => {
    const { t, send } = await world();
    const batch: View[] = [
      eventView,
      { kind: "host_website", id: "org-1", source: "host" },
      { kind: "host_instagram", id: "org-1", source: "host" },
      { kind: "reel_seen", id: "reel-1", source: "reel" },
      { kind: "reel_watched", id: "reel-1", source: "reel" },
      { kind: "host", id: "org-1", source: "event" },
    ];
    t.db.exec("UPDATE event SET state = 'delisted' WHERE id = 'ev-1'");
    t.db.exec("UPDATE organiser SET website = NULL WHERE id = 'org-1'");
    t.db.query("UPDATE reel SET unpublished_at = ? WHERE id = 'reel-1'").run(t.clock().toISOString());
    expect((await send({ views: batch })).status).toBe(204);
    // The host has no listed event, so it has no page.
    expect(views(t)).toEqual([]);
    t.db.exec("UPDATE event SET state = 'active' WHERE id = 'ev-1'");
    expect((await send({ views: batch.slice(1) })).status).toBe(204);
    expect(views(t).map((row) => row.kind)).toEqual(["host", "host_instagram"]);
    // The other link gone, and the rest back.
    t.db.exec("UPDATE organiser SET website = 'https://club.example', instagram = NULL WHERE id = 'org-1'");
    addReel(t.db, "ev-1", "AAAA1", t.clock());
    expect((await send({ views: batch })).status).toBe(204);
    expect(views(t).map((row) => `${row.kind} ${row.n}`)).toEqual([
      "event 1",
      "host 2",
      "host_instagram 1",
      "host_website 1",
      "reel_seen 1",
      "reel_watched 1",
    ]);
  });

  test("one member's opens of one thing stop at 20 a day, whatever the source, and the batch is answered as usual", async () => {
    const { t, me, send } = await world();
    const many = (view: View, n: number) => Array.from({ length: n }, () => view);
    expect((await send({ views: many(eventView, 15) })).status).toBe(204);
    expect(
      (await send({ views: [...many({ ...eventView, source: "reel" }, 85), { ...eventView, kind: "host", id: "org-1" }] })).status,
    ).toBe(204);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 1, opens: 20 });
    // Another thing, another person and another day have their own count.
    expect(totals(t, "host", "org-1")).toEqual({ people: 1, opens: 1 });
    await send({ views: many(eventView, 25) }, (await memberSession(t, 1)).token);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 2, opens: 40 });
    t.clock.advance(24 * HOUR);
    await send({ views: [eventView] }, (await t.signIn(me.phone)).accessToken);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 3, opens: 41 });
  });

  test("one member's searches stop at a day's limit, the batch is answered as usual, and its views still count", async () => {
    const { t, me, send } = await world();
    const { limit } = t.app.config.tunables.rate.searchesPerMemberDay;
    const batch = () => ({ searches: Array.from({ length: 20 }, () => search({ id: crypto.randomUUID() })) });
    for (let i = 0; i < limit / 20; i++) {
      expect((await send(batch())).status).toBe(204);
      t.clock.advance(1500);
    }
    expect((await send({ ...batch(), views: [eventView] })).status).toBe(204);
    expect(searches(t)).toHaveLength(limit);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 1, opens: 1 });
    // Another member and another day have their own.
    await send(batch(), (await memberSession(t, 1)).token);
    expect(searches(t)).toHaveLength(limit + 20);
    t.clock.advance(24 * HOUR);
    await send(batch(), (await t.signIn(me.phone)).accessToken);
    expect(searches(t)).toHaveLength(limit + 40);
  });

  test("a batch that arrives after midnight in India counts on the new day, and brings back no old salt", async () => {
    const { t, me } = await world();
    t.clock.set(new Date("2026-10-27T18:29:50Z"));
    const { accessToken } = await t.signIn(me.phone);
    const body = JSON.stringify({ id: crypto.randomUUID(), views: [eventView], searches: [search()] });
    const rawBody = heldBody(body, () => t.clock.set(new Date("2026-10-27T18:30:10Z")));
    expect((await t.call("POST", "/stats", { token: accessToken, rawBody })).status).toBe(204);
    expect(views(t).map((row) => row.day)).toEqual(["2026-10-28"]);
    expect(all(t, "SELECT day FROM view_salt")).toEqual([{ day: "2026-10-28" }]);
    expect(searches(t).map((row) => row.at)).toEqual(["2026-10-27T18:30:00.000Z"]);
  });

  test("a row names no member: the viewer is a hash with the day's salt, and once the day is over the salt is gone", async () => {
    const { t, me, send } = await world();
    await send({ views: [eventView] });
    const yesterday = all(t, "SELECT day, salt FROM view_salt")[0] as { day: string; salt: string };
    expect(yesterday.day).toBe("2026-10-27");
    const code = createHash("sha256").update(`${yesterday.salt}m:${me.memberId}`).digest("hex").slice(0, 32);
    expect(views(t).map((row) => row.viewer)).toEqual([code]);
    expect(JSON.stringify([...views(t), ...searches(t)])).not.toContain(me.memberId);

    // 23:59 IST: the day's code still holds. 00:00 IST: its salt goes, by the housekeeping alone.
    t.clock.set(new Date("2026-10-27T18:29:59Z"));
    expect(deletePastSalts(t.db, t.clock())).toBe(0);
    t.clock.set(new Date("2026-10-27T18:30:00Z"));
    expect(deletePastSalts(t.db, t.clock())).toBe(1);
    expect(all(t, "SELECT * FROM view_salt")).toEqual([]);
    // The row stays as a count, and the same person now gets a code that has nothing to do with it.
    await send({ views: [eventView] }, (await t.signIn(me.phone)).accessToken);
    const [first, second] = views(t);
    expect(first?.viewer).toBe(code);
    expect(second?.viewer).not.toBe(code);
  });

  test("the first view of a new day deletes the older salts, with no housekeeping running", async () => {
    const { t, me, send } = await world();
    await send({ views: [eventView] });
    const old = (all(t, "SELECT salt FROM view_salt")[0] as { salt: string }).salt;
    t.clock.advance(24 * HOUR);
    await send({ views: [eventView] }, (await t.signIn(me.phone)).accessToken);
    const kept = all(t, "SELECT day, salt FROM view_salt") as { day: string; salt: string }[];
    expect(kept.map((row) => row.day)).toEqual(["2026-10-28"]);
    expect(kept[0]?.salt).not.toBe(old);
  });

  test("a view and a search carry the area of the member's last location, or none", async () => {
    const { t, me, send } = await world();
    await send({ views: [eventView], searches: [search()] });
    expect(views(t)[0]?.viewer_area).toBeNull();
    await t.call("PUT", "/me/location", { token: me.token, body: { lat: 17.4486, lng: 78.3908, accuracyM: 12 } });
    await send({ views: [eventView], searches: [search({ id: "3f0f8a52-7c1f-4a52-9f0e-2f4f7f0f5a12" })] });
    expect(views(t).map((row) => [row.viewer_area, row.n])).toEqual([["madhapur", 2]]);
    expect(searches(t).map((row) => row.searcher_area)).toEqual([null, "madhapur"]);
  });

  test("a full batch in an Indian script fits, a bad one is a 400, and a loop is a 429", async () => {
    const { t, me, send } = await world();
    const long: View = { kind: "host_instagram", id: "x".repeat(64), source: "search" };
    const telugu = Array.from({ length: 20 }, (_, i) =>
      search({ id: `3f0f8a52-7c1f-4a52-9f0e-2f4f7f0f5a${i + 10}`, text: "త".repeat(100) }),
    );
    expect((await send({ views: Array.from({ length: 100 }, () => long), searches: telugu })).status).toBe(204);
    expect(searches(t)).toHaveLength(20);
    const id = SEARCH_ID;
    for (const body of [
      { id, views: [], searches: [], memberId: "x" },
      { id, views: [{ ...eventView, source: "site" }], searches: [] },
      { id, views: [{ ...eventView, kind: "like" }], searches: [] },
      { id, views: [], searches: [{ ...search(), results: -1 }] },
      { views: [], searches: [] },
      {},
    ])
      expect((await t.call("POST", "/stats", { token: me.token, body })).status).toBe(400);
    // No query either, and a refused one uses up nothing.
    for (let i = 0; i < 61; i++)
      expect((await t.call("POST", "/stats?x=1", { token: me.token, body: { id, views: [], searches: [] } })).status).toBe(400);
    const statuses = new Set<number>();
    for (let i = 0; i < 61; i++) statuses.add((await send({})).status);
    expect([...statuses]).toEqual([204, 429]);
  });
});

describe("searches", () => {
  test("the newest version of a search wins, its time stays the hour of the first, and an opened event is never cleared", async () => {
    const { t, me, send: sendAs } = await world();
    await sendAs({ searches: [search({ text: "jaz", results: 0 })] });
    t.clock.advance(HOUR);
    const { accessToken } = await t.signIn(me.phone);
    const send = (batch: { searches: SearchLog[] }) => sendAs(batch, accessToken);
    await send({ searches: [search({ text: "jazz", results: 1, openedEventId: "ev-1" })] });
    await send({ searches: [search({ text: "jazz night", results: 2 })] });
    expect(searches(t)).toEqual([
      {
        id: SEARCH_ID,
        // 11:30 in India is 11 o'clock.
        at: "2026-10-27T05:30:00.000Z",
        text: "jazz night",
        results: 2,
        place: "app",
        searcher_area: null,
        opened_event_id: "ev-1",
      },
    ]);
    // An event that does not exist is left out, and the search is kept.
    await send({ searches: [search({ id: "3f0f8a52-7c1f-4a52-9f0e-2f4f7f0f5a12", openedEventId: "gone" })] });
    expect(searches(t)[1]).toMatchObject({ text: "trek", opened_event_id: null });
  });

  test("a search cannot be tied to a member by its time: it holds only the hour, on the right day, and the log line names nobody", async () => {
    const { t, me } = await world();
    // 00:10 on the 28th in India is still the 27th in UTC.
    t.clock.set(new Date("2026-10-27T18:40:12.345Z"));
    const { accessToken } = await t.signIn(me.phone);
    await t.call("GET", "/me", { token: accessToken });
    expect(t.logs.at(-1)?.member).toMatch(/^[0-9a-f]{12}$/);
    await t.call("POST", "/stats", { token: accessToken, body: { id: crypto.randomUUID(), views: [], searches: [search()] } });
    expect(t.logs.at(-1)).toMatchObject({ route: "/stats", status: 204, member: undefined });
    expect(searches(t).map((row) => row.at)).toEqual(["2026-10-27T18:30:00.000Z"]);
  });

  test("a phone number and an email typed into the box are removed before the row is written", async () => {
    const { t, send } = await world();
    await send({ searches: [search({ text: `call ${indianMobile()} or a@example.com` })] });
    expect(searches(t)[0]?.text).toBe("call [phone] or [email]");
  });

  test("a phone number joined to letters or in another script is removed too, and other numbers stay", async () => {
    const { t, send } = await world();
    const digits = indianMobile().slice(-10);
    const inScript = (zero: string) => digits.replace(/\d/g, (d) => String.fromCodePoint(zero.codePointAt(0)! + Number(d)));
    const kept = async (text: string) => {
      const id = crypto.randomUUID();
      await send({ searches: [search({ id, text })] });
      return searches(t).find((row) => row.id === id)?.text;
    };
    expect(await kept(`call${digits}now`)).toBe("call[phone]now");
    expect(await kept(inScript("०"))).toBe("[phone]");
    expect(await kept(`${inScript("౦").slice(0, 5)} ${inScript("౦").slice(5)}`)).toBe("[phone]");
    expect(await kept(`asha${digits}@example.com`)).toBe("[email]");
    for (const text of ["500032 gachibowli", "2026-12-25", "top 10 events 2026"]) expect(await kept(text)).toBe(text);
  });
});

describe("our own phones", () => {
  test("a listed member's views, searches and booking clicks get the usual answer and are not written", async () => {
    // Member ids are made at sign-up, so the list is filled in after it.
    const { t, me, send } = await world({ STATS_EXCLUDED_MEMBERS: " someone-else , another " });
    expect(t.app.config.statsExcludedMembers).toEqual(["someone-else", "another"]);
    const click = (event: string) => t.call("POST", `/events/${event}/click`, { token: me.token, body: {} });
    t.app.config.statsExcludedMembers = [me.memberId];
    expect((await send({ views: [eventView], searches: [search()] })).status).toBe(204);
    expect((await click("ev-1")).status).toBe(204);
    expect((await click("gone")).status).toBe(404);
    expect([views(t), searches(t), all(t, "SELECT * FROM outbound_click"), all(t, "SELECT * FROM view_salt")]).toEqual([[], [], [], []]);
    // Taken off the list, the same calls count.
    t.app.config.statsExcludedMembers = [];
    await send({ views: [eventView], searches: [search()] });
    await click("ev-1");
    expect([views(t).length, searches(t).length, all(t, "SELECT * FROM outbound_click").length]).toEqual([1, 1, 1]);
  });
});

describe("site pages", () => {
  /** Serves a path the way cli.ts does. */
  const visit = (t: TestApp, path: string, headers: Record<string, string> = {}, ip = "203.0.113.7", method = "GET") => {
    const request = new Request(`http://localhost${path}`, {
      method,
      headers: { "user-agent": BROWSER, "x-forwarded-for": ip, ...headers },
    });
    return siteResponse(t.db, request, t.app.now, { onView: (kind, id) => countSiteView(t.app, request, "127.0.0.1", kind, id) });
  };

  test("an event page and a host page count under the canonical id, one person per address and browser a day", async () => {
    const { t } = await world();
    t.db.query("UPDATE listing SET src_slug = 'jazz-night' WHERE event_id = 'ev-1'").run();
    expect(visit(t, "/e/jazz-night").status).toBe(200);
    expect(visit(t, "/e/ev-1/").status).toBe(200);
    expect(visit(t, "/o/board-room").status).toBe(200);
    expect(totals(t, "event", "ev-1")).toEqual({ people: 1, opens: 2 });
    expect(totals(t, "host", "org-1")).toEqual({ people: 1, opens: 1 });
    visit(t, "/e/ev-1", {}, "203.0.113.8");
    visit(t, "/e/ev-1", { "user-agent": `${BROWSER} Edg/141.0` });
    expect(totals(t, "event", "ev-1")).toEqual({ people: 3, opens: 4 });
    expect(new Set(views(t).map((row) => `${row.source} ${row.viewer_area}`))).toEqual(new Set(["site null"]));
    expect(JSON.stringify(views(t))).not.toMatch(/203\.0\.113|Mozilla/);
  });

  test("a bot, a missing user agent, a prefetch, a HEAD and a page that is not there count nothing and still get their answer", async () => {
    const { t } = await world();
    expect(visit(t, "/e/ev-1", { "user-agent": GOOGLEBOT }).status).toBe(200);
    expect(visit(t, "/e/ev-1", { "user-agent": "" }).status).toBe(200);
    expect(visit(t, "/e/ev-1", { "sec-purpose": "prefetch;prerender" }).status).toBe(200);
    expect(visit(t, "/e/ev-1", { purpose: "prefetch" }).status).toBe(200);
    expect(visit(t, "/e/ev-1", {}, "203.0.113.7", "HEAD").status).toBe(200);
    expect(visit(t, "/e/gone").status).toBe(404);
    expect(visit(t, "/o/gone").status).toBe(404);
    expect(visit(t, "/e/ev-1.ics").status).toBe(200);
    expect(visit(t, "/").status).toBe(200);
    expect(views(t)).toEqual([]);
  });

  test("a page another site loads as an image, with fetch or in a frame counts nothing and is the same page; one a person opens counts", async () => {
    const { t } = await world();
    const page = await visit(t, "/e/ev-1", { "user-agent": GOOGLEBOT }).text();
    // What Chromium sends for each. A frame is a navigation too, so only its destination tells it apart.
    for (const [mode, dest] of [
      ["no-cors", "image"],
      ["cors", "empty"],
      ["same-origin", "empty"],
      ["navigate", "iframe"],
      ["navigate", "embed"],
      ["navigate", "object"],
    ] as const) {
      const headers = { "sec-fetch-mode": mode, "sec-fetch-dest": dest };
      const response = visit(t, "/e/ev-1", headers);
      expect([response.status, (await response.text()) === page]).toEqual([200, true]);
      expect(visit(t, "/o/board-room", headers).status).toBe(200);
    }
    expect(views(t)).toEqual([]);
    visit(t, "/e/ev-1", { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" });
    visit(t, "/o/board-room", { "sec-fetch-mode": "navigate", "sec-fetch-dest": "document" });
    expect([totals(t, "event", "ev-1"), totals(t, "host", "org-1")]).toEqual([
      { people: 1, opens: 1 },
      { people: 1, opens: 1 },
    ]);
  });

  test("a write that fails leaves the page as it was and tells the operator", async () => {
    const { t } = await world();
    const before = await visit(t, "/e/ev-1", { "user-agent": GOOGLEBOT }).text();
    t.db.exec("DROP TABLE view_log");
    const page = visit(t, "/e/ev-1");
    expect(page.status).toBe(200);
    expect(await page.text()).toBe(before);
    expect(t.logs.at(-1)).toMatchObject({ route: "site-view", status: 500, error: "SQLiteError" });
    expect(t.alerts.sent.map((alert) => alert.kind)).toEqual(["site_stats site-view"]);
  });

  test("one address counts at most 100 views of a page a day, whatever its browser says, and still gets the page", async () => {
    const { t } = await world();
    const times = (n: number, path: string, ip: (i: number) => string) => {
      for (let i = 0; i < n; i++) expect(visit(t, path, { "user-agent": `${BROWSER} v${i}` }, ip(i)).status).toBe(200);
    };
    times(105, "/e/ev-1", () => "203.0.113.7");
    expect(totals(t, "event", "ev-1")).toEqual({ people: 100, opens: 100 });
    // It is not a failure, so nobody is alerted. Another page and another address have their own count.
    expect(t.alerts.sent).toEqual([]);
    times(1, "/o/board-room", () => "203.0.113.7");
    times(1, "/e/ev-1", () => "203.0.113.8");
    expect([totals(t, "host", "org-1"), totals(t, "event", "ev-1")]).toEqual([
      { people: 1, opens: 1 },
      { people: 101, opens: 101 },
    ]);
    // Every address of one IPv6 /64 is one, however it is written. The next /64 is another.
    times(105, "/o/board-room", (i) => (i % 2 === 0 ? `2001:db8:0:1::${i.toString(16)}` : `2001:db8::1:2:3:4:${i.toString(16)}`));
    expect(totals(t, "host", "org-1")).toEqual({ people: 101, opens: 101 });
    times(1, "/o/board-room", () => "2001:db8:0:2::1");
    expect(totals(t, "host", "org-1")).toEqual({ people: 102, opens: 102 });
    t.clock.advance(24 * HOUR);
    times(1, "/e/ev-1", () => "203.0.113.7");
    expect(totals(t, "event", "ev-1")).toEqual({ people: 102, opens: 102 });
  });
});

describe("POST /api/search-log", () => {
  const post = (t: TestApp, body: unknown, headers: Record<string, string> = {}, method = "POST") =>
    searchLogResponse(
      t.app,
      new Request("http://turnout.example/api/search-log", {
        method,
        headers: { "user-agent": BROWSER, "x-forwarded-for": "203.0.113.7", "sec-fetch-site": "same-origin", ...headers },
        body: method === "POST" ? (typeof body === "string" ? body : JSON.stringify(body)) : undefined,
      }),
      "127.0.0.1",
    );

  test("writes a search typed on the map, and the event it led to", async () => {
    const { t } = await world();
    const fetched = { "sec-fetch-mode": "cors" };
    expect((await post(t, search({ text: "jazz", results: 1 }), fetched)).status).toBe(204);
    // A beacon is sent as text/plain.
    expect((await post(t, search({ text: "jazz", results: 1, openedEventId: "ev-1" }), { "content-type": "text/plain" })).status).toBe(204);
    expect(searches(t)).toMatchObject([{ text: "jazz", results: 1, place: "map", searcher_area: null, opened_event_id: "ev-1" }]);
  });

  test("a search that arrives after the hour ends is in the hour it arrived in", async () => {
    const { t } = await world();
    t.clock.set(new Date("2026-10-27T18:29:50Z"));
    const body = heldBody(JSON.stringify(search()), () => t.clock.set(new Date("2026-10-27T18:30:10Z")));
    const headers = { "user-agent": BROWSER, "sec-fetch-site": "same-origin" };
    const request = new Request("http://turnout.example/api/search-log", { method: "POST", headers, body });
    expect((await searchLogResponse(t.app, request, "127.0.0.1")).status).toBe(204);
    expect(searches(t).map((row) => row.at)).toEqual(["2026-10-27T18:30:00.000Z"]);
  });

  test("only our own pages may send one: Sec-Fetch-Site decides, else the Origin's host", async () => {
    const { t } = await world();
    const { "sec-fetch-site": _, ...none } = { "sec-fetch-site": "" };
    const from = (headers: Record<string, string>) => {
      const request = new Request("http://turnout.example/api/search-log", {
        method: "POST",
        headers: { "user-agent": BROWSER, ...none, ...headers },
        body: JSON.stringify(search()),
      });
      return searchLogResponse(t.app, request, "127.0.0.1").then((response) => response.status);
    };
    expect(await from({ "sec-fetch-site": "cross-site", origin: "http://turnout.example" })).toBe(403);
    expect(await from({ origin: "https://evil.example" })).toBe(403);
    expect(await from({ origin: "null" })).toBe(403);
    expect(await from({})).toBe(403);
    expect(searches(t)).toEqual([]);
    expect(await from({ origin: "https://turnout.example" })).toBe(204);
    expect(searches(t)).toHaveLength(1);
  });

  test("a bot is not written, a bad or big body and another method are refused, and one address has a limit", async () => {
    const { t } = await world();
    expect((await post(t, search(), { "user-agent": GOOGLEBOT })).status).toBe(204);
    expect((await post(t, "{")).status).toBe(400);
    expect((await post(t, { ...search(), extra: 1 })).status).toBe(400);
    expect((await post(t, search({ id: "not-a-uuid" }))).status).toBe(400);
    expect((await post(t, `${JSON.stringify(search())}${" ".repeat(1024)}`)).status).toBe(413);
    const get = await post(t, null, {}, "GET");
    expect([get.status, get.headers.get("allow")]).toEqual([405, "POST"]);
    expect(searches(t)).toEqual([]);
    const statuses: number[] = [];
    // One IPv6 customer has a whole /64, so its addresses are one.
    for (let i = 0; i < 121; i++) statuses.push((await post(t, search(), { "x-forwarded-for": `2001:db8:0:1::${i + 1}` })).status);
    expect(statuses.at(0)).toBe(204);
    expect(statuses.at(-1)).toBe(429);
    expect((await post(t, search(), { "x-forwarded-for": "203.0.113.8" })).status).toBe(204);
  });

  test("one address that stays under the minute's limit stops at 2,000 searches a day, and starts again the next day", async () => {
    const { t } = await world();
    const statuses: number[] = [];
    for (let i = 0; i < 2100; i++) {
      if (i % 100 === 0) t.clock.advance(60_000);
      statuses.push((await post(t, search({ id: crypto.randomUUID() }))).status);
    }
    expect(statuses.indexOf(429)).toBe(2000);
    expect(searches(t)).toHaveLength(2000);
    expect((await post(t, search(), { "x-forwarded-for": "203.0.113.8" })).status).toBe(204);
    t.clock.advance(24 * HOUR);
    expect((await post(t, search())).status).toBe(204);
  });
});
