import { describe, expect, test } from "bun:test";
import { rsvpResponseSchema } from "@turnout/contract/app/rsvp";
import { hostApp } from "@turnout/contract/hostLink";
import { apiResponse } from "../src/admin/server.js";
import { runTickerPass } from "../src/app-api/index.js";
import { resolveOrganiserId } from "../src/catalog/organiser.js";
import { addMuteRule, removeMuteRule } from "../src/curation/mute.js";
import { eraseMember } from "../src/social/deletion.js";
import { clearStartedRsvpDetails, setRsvp } from "../src/social/rsvp.js";
import { type TestApp, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { seedMember, seedShow } from "./helpers/socialFixture.js";

const HOUR = 3_600_000;
const HOST_PAGE = "https://www.instagram.com/some.host/";
const at = (t: TestApp, hours: number) => new Date(t.clock().getTime() + hours * HOUR).toISOString();
const rows = (t: TestApp) =>
  t.db.query("SELECT member_id, event_id, instagram, shared_at, passed_at FROM rsvp ORDER BY member_id, event_id").all() as {
    member_id: string;
    event_id: string;
    instagram: string | null;
    shared_at: string | null;
    passed_at: string | null;
  }[];

async function world() {
  const t = await testApp();
  seedShow(t.db, { id: "ev-dm", title: "Terrace jam", startsAt: at(t, 48), url: HOST_PAGE });
  seedShow(t.db, { id: "ev-started", title: "Under way", startsAt: at(t, -1), url: HOST_PAGE });
  seedShow(t.db, { id: "ev-page", title: "Booked on a page", startsAt: at(t, 48) });
  const me = await memberSession(t, 0, { name: "Asha" });
  const put = (body: unknown, path = "/events/ev-dm/rsvp") => t.call("PUT", path, { token: me.token, body });
  const mine = async () => rsvpResponseSchema.parse(await (await t.call("GET", "/events/ev-dm/rsvp", { token: me.token })).json()).rsvp;
  const admin = (method: string, path: string) =>
    apiResponse(
      {
        read: t.db,
        write: t.db,
        agentRunsDir: "/nonexistent",
        now: () => t.clock(),
        startRun: () => ({ runId: "r", logPath: "x" }),
      },
      new Request(`http://127.0.0.1:3001${path}`, { method }),
    );
  return { t, me, put, mine, admin };
}

test("an event has no booking page when its link opens WhatsApp or Instagram", () => {
  for (const link of [
    "https://wa.me/12025550100",
    "https://wa.link/abc123",
    "http://chat.whatsapp.com/abc",
    "https://api.whatsapp.com/send?phone=1",
  ]) {
    expect(hostApp(link)).toBe("whatsapp");
  }
  for (const link of [
    "https://www.instagram.com/some.host/",
    "https://instagram.com/p/abc/",
    "HTTPS://M.Instagram.com/x",
    "https://ig.me/m/x",
  ]) {
    expect(hostApp(link)).toBe("instagram");
  }
  const pages = ["https://lu.ma/abc", "https://notinstagram.com/x", "https://wa.me@evil.example/", "https://evil.example/?u=wa.me"];
  for (const link of [...pages, "https://instagram.com.evil.example/", "wa.me/1", "https://constructor/", "", null, undefined]) {
    expect(hostApp(link)).toBeNull();
  }
});

describe("I'm coming routes", () => {
  test("coming without sharing gives the host nothing, and saves the event so the reminder covers it", async () => {
    const { t, me, put, mine } = await world();
    expect(await mine()).toBeNull();
    expect((await put({ share: false })).status).toBe(200);
    expect(await mine()).toEqual({ shared: false, instagram: null, passed: false });
    expect(rows(t)).toEqual([{ member_id: me.memberId, event_id: "ev-dm", instagram: null, shared_at: null, passed_at: null }]);
    expect(t.db.query("SELECT member_id, event_id FROM event_save").all()).toEqual([{ member_id: me.memberId, event_id: "ev-dm" }]);
  });

  test("a repeat replaces the choice, and un-sharing forgets the Instagram name", async () => {
    const { t, me, put, mine } = await world();
    expect((await put({ share: true, instagram: "https://instagram.com/Asha.K/" })).status).toBe(200);
    expect(await mine()).toEqual({ shared: true, instagram: "asha.k", passed: false });
    t.clock.advance(1000);
    expect((await put({ share: true })).status).toBe(200);
    expect(await mine()).toEqual({ shared: true, instagram: null, passed: false });
    expect(rows(t)[0]?.shared_at).toBe(t.clock().toISOString());
    expect((await put({ share: true, instagram: "@asha" })).status).toBe(200);
    expect((await put({ share: false })).status).toBe(200);
    expect(await mine()).toEqual({ shared: false, instagram: null, passed: false });
    expect((await t.call("DELETE", "/events/ev-dm/rsvp", { token: me.token })).status).toBe(204);
    expect((await t.call("DELETE", "/events/ev-dm/rsvp", { token: me.token, body: {} })).status).toBe(204);
    expect(await mine()).toBeNull();
    expect(rows(t)).toEqual([]);
  });

  test("refuses a bad body, an unknown event, an event that has started and one with a booking page", async () => {
    const { t, me, put } = await world();
    const code = async (response: Response) => ((await response.json()) as { error: { code: string } }).error.code;
    for (const body of [
      {},
      { share: "yes" },
      { share: false, instagram: "asha" },
      { share: true, phone: "1" },
      { share: true, instagram: "no spaces" },
    ]) {
      expect((await put(body)).status).toBe(400);
    }
    expect((await put({ share: false }, "/events/ev-dm/rsvp?x=1")).status).toBe(400);
    expect((await t.call("DELETE", "/events/ev-dm/rsvp", { token: me.token, body: { share: true } })).status).toBe(400);
    for (const method of ["GET", "PUT", "DELETE"]) {
      const body = method === "PUT" ? { body: { share: false } } : {};
      expect((await t.call(method, "/events/nope/rsvp", { token: me.token, ...body })).status).toBe(404);
    }
    const started = await put({ share: false }, "/events/ev-started/rsvp");
    expect([started.status, await code(started)]).toEqual([409, "outside_window"]);
    const page = await put({ share: false }, "/events/ev-page/rsvp");
    expect([page.status, await code(page)]).toEqual([409, "has_booking_page"]);
    expect(rows(t)).toEqual([]);
    expect(t.db.query("SELECT * FROM event_save").all()).toEqual([]);
  });
});

describe("the list for the host", () => {
  test("counts everyone, hands over only the people who agreed, once each is marked, and logs how many", async () => {
    const { t, me, put, mine, admin } = await world();
    const quiet = seedMember(t.db, t.clock(), { phoneIndex: 1, name: "Quiet" });
    const banned = seedMember(t.db, t.clock(), { phoneIndex: 2, name: "Banned" });
    await put({ share: true, instagram: "asha.k" });
    setRsvp(t.db, quiet, "ev-dm", { share: false }, t.clock());
    setRsvp(t.db, banned, "ev-dm", { share: true }, t.clock());
    t.db.query("UPDATE member SET state = 'suspended' WHERE id = ?").run(banned);

    const list = async () => ((await (await admin("GET", "/api/rsvps")).json()) as { events: object[] }).events;
    const event = { eventId: "ev-dm", title: "Terrace jam", startsAt: at(t, 48), host: null, link: HOST_PAGE, open: true };
    expect(await list()).toEqual([{ ...event, coming: 2, shared: 1, unpassed: 1 }]);

    const passed = await admin("POST", "/api/rsvps/ev-dm/pass");
    expect(passed.status).toBe(200);
    const { guests, text } = (await passed.json()) as { guests: number; text: string };
    expect(guests).toBe(1);
    const phone = (t.db.query("SELECT phone FROM member_private WHERE member_id = ?").get(me.memberId) as { phone: string }).phone;
    expect(text).toContain(`1. Asha, ${phone}, instagram.com/asha.k`);
    expect(text).toContain("plan to come: 2");
    expect(text).not.toMatch(/Quiet|Banned/);
    expect(await mine()).toEqual({ shared: true, instagram: "asha.k", passed: true });
    expect(await list()).toEqual([{ ...event, coming: 2, shared: 1, unpassed: 0 }]);
    expect(t.db.query("SELECT action, subject_kind, subject_id, detail FROM operator_action").all()).toEqual([
      { action: "rsvp_pass", subject_kind: "event", subject_id: "ev-dm", detail: '{"guests":1}' },
    ]);
    // Taking it back after the hand-over stops the next one, and the app still says this host has the details.
    await put({ share: false });
    expect(await mine()).toEqual({ shared: false, instagram: null, passed: true });
    expect((await admin("POST", "/api/rsvps/ev-dm/pass")).status).toBe(409);
  });

  test("nothing goes out for an unknown event, one nobody shared with, or one that has started", async () => {
    const { t, put, admin } = await world();
    expect((await admin("POST", "/api/rsvps/nope/pass")).status).toBe(409);
    await put({ share: false });
    expect((await admin("POST", "/api/rsvps/ev-dm/pass")).status).toBe(409);
    await put({ share: true });
    t.clock.advance(48 * HOUR);
    expect((await admin("POST", "/api/rsvps/ev-dm/pass")).status).toBe(409);
    expect(rows(t)[0]?.passed_at).toBeNull();
    expect(t.db.query("SELECT * FROM operator_action").all()).toEqual([]);
  });

  test("coming off the list after a hand-over leaves every count, and the app still knows if the member comes back", async () => {
    const { t, me, put, mine, admin } = await world();
    await put({ share: true, instagram: "asha.k" });
    expect((await admin("POST", "/api/rsvps/ev-dm/pass")).status).toBe(200);
    for (let i = 0; i < 2; i += 1) expect((await t.call("DELETE", "/events/ev-dm/rsvp", { token: me.token })).status).toBe(204);
    expect(await mine()).toBeNull();
    expect(await (await admin("GET", "/api/rsvps")).json()).toEqual({ events: [] });
    expect((await admin("POST", "/api/rsvps/ev-dm/pass")).status).toBe(409);
    expect(rows(t)).toMatchObject([{ instagram: null, shared_at: null }]);
    await put({ share: false });
    expect(await mine()).toEqual({ shared: false, instagram: null, passed: true });
  });

  test("agreeing covers one host and one day: when either changes it lapses until the member agrees again", async () => {
    const { t, put, mine, admin } = await world();
    const [first, second] = ["Host One", "Host Two"].map((name) => resolveOrganiserId(t.db, name, at(t, 0)) as string);
    const host = (id?: string) => t.db.query("UPDATE event SET organiser_id = ? WHERE id = 'ev-dm'").run(id ?? null);
    const start = (hours: number) => t.db.query("UPDATE event SET starts_at = ? WHERE id = 'ev-dm'").run(at(t, hours));
    const pass = async () => (await admin("POST", "/api/rsvps/ev-dm/pass")).status;
    const counts = async () => ((await (await admin("GET", "/api/rsvps")).json()) as { events: object[] }).events[0];
    host(first);
    await put({ share: true });
    for (const [change, back] of [
      [() => host(second), () => host(first)],
      [() => start(48 + 24), () => start(48)],
    ] as const) {
      change();
      expect(await mine()).toEqual({ shared: false, instagram: null, passed: false });
      expect(await counts()).toMatchObject({ coming: 1, shared: 0, unpassed: 0 });
      expect(await pass()).toBe(409);
      back();
      expect(await mine()).toMatchObject({ shared: true });
    }
    expect(await pass()).toBe(200);
    // The same host still has the details after a postponement. A new host does not, and gets them only after a new yes.
    start(72);
    expect(await mine()).toEqual({ shared: false, instagram: null, passed: true });
    host(second);
    expect(await mine()).toEqual({ shared: false, instagram: null, passed: false });
    await put({ share: true });
    expect(await mine()).toEqual({ shared: true, instagram: null, passed: false });
    expect(await counts()).toMatchObject({ coming: 1, shared: 1, unpassed: 1 });
    expect(await pass()).toBe(200);
  });

  test("the list closes while the event is muted, down or bookable on a page, because the app no longer shows the member their answer", async () => {
    const { t, put, admin } = await world();
    await put({ share: true });
    const open = async () => ((await (await admin("GET", "/api/rsvps")).json()) as { events: { open: boolean }[] }).events[0]?.open;
    const set = (sql: string) => () => void t.db.exec(`UPDATE event SET ${sql} WHERE id = 'ev-dm'`);
    const close = [
      [() => addMuteRule(t.db, "source", "communitie"), () => removeMuteRule(t.db, "source", "communitie")],
      [set("state = 'delisted'"), set("state = 'active'")],
      [set("booking_url = 'https://example.test/book'"), set(`booking_url = '${HOST_PAGE}'`)],
    ] as const;
    for (const [shut, reopen] of close) {
      shut();
      expect(await open()).toBe(false);
      expect((await admin("POST", "/api/rsvps/ev-dm/pass")).status).toBe(409);
      expect(rows(t)[0]?.passed_at).toBeNull();
      reopen();
      expect(await open()).toBe(true);
    }
    expect((await admin("POST", "/api/rsvps/ev-dm/pass")).status).toBe(200);
  });
});

describe("what is forgotten", () => {
  test("the Instagram name goes when the event starts, by the ticker, and the answer stays as a count", async () => {
    const { t, put } = await world();
    await put({ share: true, instagram: "asha.k" });
    t.clock.advance(48 * HOUR - 1000);
    expect(clearStartedRsvpDetails(t.db, t.clock())).toBe(0);
    t.clock.advance(1000);
    expect((await runTickerPass(t.app, "test")).ran).toBe(true);
    expect(rows(t)).toMatchObject([{ event_id: "ev-dm", instagram: null }]);
  });

  test("erasing an account deletes its answers and nobody else's", async () => {
    const { t, me, put } = await world();
    const other = seedMember(t.db, t.clock(), { phoneIndex: 1 });
    await put({ share: true, instagram: "asha.k" });
    setRsvp(t.db, other, "ev-dm", { share: false }, t.clock());
    expect(eraseMember(t.db, me.memberId, { kind: "self" }, t.clock())).toMatchObject({ ok: true });
    expect(rows(t).map((row) => row.member_id)).toEqual([other]);
  });
});
