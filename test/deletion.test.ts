import { describe, expect, test } from "bun:test";
import { errorBodySchema } from "@turnout/contract/app/errors";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import { housekeeping } from "../src/app-api/housekeeping.js";
import { appRoutes } from "../src/app-api/routes/index.js";
import { banReason, isPhoneRefused } from "../src/social/bans.js";
import { eraseMember, purgeErasedConsent } from "../src/social/deletion.js";
import { getMember } from "../src/social/members.js";
import { suspendMember } from "../src/social/operator.js";
import { heldBody, type TestApp, testApp } from "./appHelpers.js";
import { memberSession, type Session } from "./helpers/appFixture.js";
import { seedShow } from "./helpers/socialFixture.js";
import { makePng } from "./imageFixtures.js";

const MINUTE = 60_000;
const errorOf = async (response: Response) => errorBodySchema.parse(await response.json()).error;

/** Puts a photo in the store for the member and points their profile at it, with a key the store accepts. */
async function storeFiles(t: TestApp, memberId: string, n: number): Promise<string[]> {
  const photo = `photos/file-${n}.jpg`;
  t.db.query("UPDATE member_private SET photo_key = ? WHERE member_id = ?").run(photo, memberId);
  await t.app.store.put(photo, new Uint8Array([1, 2, 3]), "image/jpeg");
  return [photo];
}

async function deleteCode(t: TestApp, who: Session): Promise<{ challengeId: string; code: string; expiresAt: string }> {
  // One phone asks from one address: only the address that asked gets an open challenge back.
  const response = await t.call("POST", "/me/delete-code", { token: who.token, ip: "10.9.0.1" });
  expect(response.status).toBe(200);
  const body = (await response.json()) as { challengeId: string; expiresAt: string };
  return { ...body, code: t.sender.lastCode(who.phone) as string };
}

const confirm = (t: TestApp, who: Session, challengeId: string, code: string) =>
  t.call("DELETE", "/me", { token: who.token, body: { challengeId, code } });

/** Every table and column whose text holds the needle. */
function whereFound(t: TestApp, needle: string): string[] {
  const tables = t.db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
  const found: string[] = [];
  for (const { name } of tables) {
    const columns = t.db.query(`PRAGMA table_info(${name})`).all() as { name: string }[];
    for (const column of columns) {
      const row = t.db.query(`SELECT COUNT(*) AS n FROM ${name} WHERE CAST(${column.name} AS TEXT) LIKE ?`).get(`%${needle}%`) as {
        n: number;
      };
      if (row.n > 0) found.push(`${name}.${column.name}`);
    }
  }
  return found;
}

describe("POST /me/delete-code and DELETE /me", () => {
  test("a code goes to the member's own number and lives five minutes", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const sentBefore = t.sender.sent.length;
    const issued = await deleteCode(t, who);
    expect(t.sender.sent.length).toBe(sentBefore + 1);
    expect(t.sender.sent.at(-1)?.phone).toBe(who.phone);
    expect(Date.parse(issued.expiresAt) - t.clock().getTime()).toBe(5 * MINUTE);
    const row = t.db.query("SELECT purpose FROM otp_challenge WHERE id = ?").get(issued.challengeId);
    expect(row).toEqual({ purpose: "delete_account" });
    expect((await t.call("POST", "/me/delete-code", { token: who.token, body: { extra: 1 } })).status).toBe(400);
  });

  test("a sign-in challenge cannot confirm a deletion: 403, and the account stays", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const signIn = await t.call("POST", "/auth/otp", { body: { phone: who.phone, purpose: "sign_in" } });
    const { challengeId } = (await signIn.json()) as { challengeId: string };
    const code = t.sender.lastCode(who.phone) as string;
    const response = await confirm(t, who, challengeId, code);
    expect(response.status).toBe(403);
    expect((await errorOf(response)).code).toBe("forbidden");
    expect(getMember(t.db, who.memberId)?.state).toBe("active");
  });

  test("a delete code cannot sign anyone in: /auth/otp/verify answers 400 and opens no session", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const sessions = () => (t.db.query("SELECT COUNT(*) AS n FROM auth_session WHERE member_id = ?").get(who.memberId) as { n: number }).n;
    const before = sessions();
    const issued = await deleteCode(t, who);
    const verify = await t.call("POST", "/auth/otp/verify", {
      body: { challengeId: issued.challengeId, phone: who.phone, code: issued.code, noticeVersion: NOTICE_VERSION },
    });
    expect(verify.status).toBe(400);
    expect((await errorOf(verify)).code).toBe("invalid_code");
    expect(sessions()).toBe(before);
    // The refused try did not spend the code: it still confirms the deletion.
    expect((await confirm(t, who, issued.challengeId, issued.code)).status).toBe(204);
  });

  test("a wrong, used, expired, unknown or someone else's code is a 400", async () => {
    const t = await testApp();
    const a = await memberSession(t, 0);
    const b = await memberSession(t, 1);
    const first = await deleteCode(t, a);
    const wrong = first.code === "000000" ? "000001" : "000000";
    expect((await confirm(t, a, first.challengeId, wrong)).status).toBe(400);
    expect((await confirm(t, b, first.challengeId, first.code)).status).toBe(400);
    expect((await confirm(t, a, "no-such-challenge", first.code)).status).toBe(400);
    // The wrong try above did not spend the code; five minutes and a second does.
    t.clock.set(new Date(t.clock().getTime() + 5 * MINUTE + 1000));
    const expired = await confirm(t, a, first.challengeId, first.code);
    expect(expired.status).toBe(400);
    expect((await errorOf(expired)).code).toBe("invalid_code");
    t.clock.set(new Date(t.clock().getTime() - 5 * MINUTE));
    const second = await deleteCode(t, a);
    expect((await confirm(t, a, second.challengeId, second.code)).status).toBe(204);
    const again = await t.call("DELETE", "/me", { token: a.token, body: { challengeId: second.challengeId, code: second.code } });
    expect(again.status).toBe(401);
    expect(getMember(t.db, b.memberId)?.state).toBe("active");
  });

  test("the body is strict", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const issued = await deleteCode(t, who);
    const response = await t.call("DELETE", "/me", {
      token: who.token,
      body: { challengeId: issued.challengeId, code: issued.code, why: "x" },
    });
    expect(response.status).toBe(400);
    expect(getMember(t.db, who.memberId)?.state).toBe("active");
  });

  test("the delete code is under the sign-in limits: a number asked too often gets a 429", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) {
      statuses.push((await t.call("POST", "/me/delete-code", { token: who.token, ip: "10.9.0.1" })).status);
      t.clock.advance(31 * 1000);
    }
    expect(statuses).toContain(429);
  });

  test("after deletion the id, the phone and the name are found only in the tombstone and consent rows", async () => {
    const t = await testApp();
    const gone = await memberSession(t, 0);
    await memberSession(t, 1);
    const files = await storeFiles(t, gone.memberId, 1);
    const now = t.clock().toISOString();
    t.db
      .query(
        "INSERT INTO device (id, member_id, session_id, expo_token, platform, created_at, last_seen_at) VALUES ('dev1', ?1, (SELECT id FROM auth_session WHERE member_id = ?1 LIMIT 1), 'ExponentPushToken[abcdefgh1234]', 'ios', ?2, ?2)",
      )
      .run(gone.memberId, now);
    t.db
      .query("INSERT INTO notice (id, member_id, kind, dedupe_key, created_at, stale_after) VALUES ('n1', ?, 'no_group', 'k1', ?, ?)")
      .run(gone.memberId, now, now);
    expect(whereFound(t, gone.memberId).length).toBeGreaterThan(3);

    const issued = await deleteCode(t, gone);
    expect((await confirm(t, gone, issued.challengeId, issued.code)).status).toBe(204);

    // The audit trail names the tombstone id (and a code, never a name) for its year, so it stays.
    const allowed = new Set(["member.id", "consent_record.member_id", "operator_action.subject_id"]);
    for (const needle of [gone.memberId, gone.phone, gone.phone.slice(1), "Member0"]) {
      expect(whereFound(t, needle).filter((place) => !allowed.has(place))).toEqual([]);
    }
    expect(getMember(t.db, gone.memberId)).toMatchObject({ state: "deleted", state_reason: "self", phone: null });
    expect(t.db.query("SELECT COUNT(*) AS n FROM consent_record WHERE member_id = ?").get(gone.memberId)).toEqual({ n: 1 });
    for (const key of files) expect(await t.app.store.get(key)).toBeNull();
    expect(t.db.query("SELECT COUNT(*) AS n FROM ban").get()).toEqual({ n: 0 });
  });

  test("every token stops working", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const issued = await deleteCode(t, who);
    expect((await confirm(t, who, issued.challengeId, issued.code)).status).toBe(204);
    expect((await t.call("GET", "/me", { token: who.token })).status).toBe(401);
  });

  test("the same number signs up fresh after a deletion, with no ban row", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const issued = await deleteCode(t, who);
    expect((await confirm(t, who, issued.challengeId, issued.code)).status).toBe(204);
    const again = await t.signIn(who.phone);
    const me = await t.call("GET", "/me", { token: again.accessToken });
    expect(me.status).toBe(200);
    const row = t.db
      .query("SELECT m.id, m.state AS status FROM member m JOIN member_private p ON p.member_id = m.id WHERE p.phone = ?")
      .get(who.phone) as { id: string; status: string };
    expect(row.id).not.toBe(who.memberId);
    expect(row.status).toBe("active");
    expect(banReason(t.db, t.app.config.banPepper, who.phone)).toBeNull();
  });
});

describe("eraseMember with a ban", () => {
  test("it writes one ban row with no member id, erases the account and refuses the number at sign-in", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const files = await storeFiles(t, who.memberId, 2);
    const result = eraseMember(t.db, who.memberId, { kind: "ban", pepper: t.app.config.banPepper, reason: "report_upheld" }, t.clock());
    expect(result).toEqual({ ok: true, fileKeys: expect.arrayContaining(files) });
    expect(t.db.query("SELECT COUNT(*) AS n FROM ban").get()).toEqual({ n: 1 });
    expect(isPhoneRefused(t.db, t.app.config.banPepper, who.phone)).toBe(true);
    expect(getMember(t.db, who.memberId)).toMatchObject({ state: "deleted", state_reason: "ban", phone: null });
    // The number gets the answer anyone gets, but no message and no code that could ever verify.
    const sent = t.sender.sent.length;
    const refused = await t.call("POST", "/auth/otp", { body: { phone: who.phone, purpose: "sign_in" } });
    expect(refused.status).toBe(200);
    expect(t.sender.sent).toHaveLength(sent);
  });

  test("a second erase of the same member changes nothing", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    expect(eraseMember(t.db, who.memberId, { kind: "self" }, t.clock()).ok).toBe(true);
    expect(eraseMember(t.db, who.memberId, { kind: "self" }, t.clock())).toEqual({ ok: false, error: "not_found" });
  });
});

describe("eraseMember on request", () => {
  test("it behaves like a self deletion: no ban row, the number is free, a second erase changes nothing", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const result = eraseMember(t.db, who.memberId, { kind: "request" }, t.clock());
    expect(result.ok).toBe(true);
    expect(getMember(t.db, who.memberId)).toMatchObject({ state: "deleted", state_reason: "request", phone: null });
    expect(t.db.query("SELECT COUNT(*) AS n FROM ban").get()).toEqual({ n: 0 });
    expect(isPhoneRefused(t.db, t.app.config.banPepper, who.phone)).toBe(false);
    expect(eraseMember(t.db, who.memberId, { kind: "request" }, t.clock())).toEqual({ ok: false, error: "not_found" });
  });
});

describe("a suspended member's own deletion", () => {
  test("a member the operator suspended can still ask for a delete code and delete", async () => {
    const t = await testApp();
    const b = await memberSession(t, 1);
    expect(suspendMember(t.db, b.memberId, t.clock()).ok).toBe(true);
    // Every other route says why; these two are let through.
    expect((await t.call("GET", "/me", { token: b.token })).status).toBe(403);
    const issued = await deleteCode(t, b);
    expect((await confirm(t, b, issued.challengeId, issued.code)).status).toBe(204);
    expect(getMember(t.db, b.memberId)).toMatchObject({ state: "deleted", phone: null });
  });
});

describe("consent after an erase", () => {
  test("a tombstone's consent is kept a year after the erase, then purged; a live member's is never touched", async () => {
    const t = await testApp();
    const gone = await memberSession(t, 0);
    const later = await memberSession(t, 1);
    const live = await memberSession(t, 2);
    const consent = (memberId: string) =>
      (t.db.query("SELECT COUNT(*) AS n FROM consent_record WHERE member_id = ?").get(memberId) as { n: number }).n;
    const day = 24 * 60 * 60 * 1000;

    expect(eraseMember(t.db, gone.memberId, { kind: "self" }, t.clock()).ok).toBe(true);
    t.clock.advance(30 * day);
    expect(eraseMember(t.db, later.memberId, { kind: "self" }, t.clock()).ok).toBe(true);

    t.clock.advance(335 * day - 1000);
    expect(purgeErasedConsent(t.db, t.clock())).toBe(0);
    t.clock.advance(2000);
    expect(purgeErasedConsent(t.db, t.clock())).toBe(1);
    expect([consent(gone.memberId), consent(later.memberId), consent(live.memberId)]).toEqual([0, 1, 1]);

    // The ticker's housekeeping runs the same purge.
    t.clock.advance(400 * day);
    await housekeeping(t.app);
    expect([consent(later.memberId), consent(live.memberId)]).toEqual([0, 1]);
  });
});

describe("a request in flight while its account is erased", () => {
  /** Every member route that reads a body, with a call that writes when the account is there. */
  const CALLS: Record<string, { path: string; body: unknown }> = {
    "PATCH /me/profile": { path: "/me/profile", body: { firstName: "Asha" } },
    "PUT /me/photo": { path: "/me/photo", body: makePng(8, 8) },
    "POST /me/consent": { path: "/me/consent", body: { noticeVersion: NOTICE_VERSION } },
    "POST /me/delete-code": { path: "/me/delete-code", body: {} },
    "DELETE /me": { path: "/me", body: { challengeId: "c1", code: "123456" } },
    "PUT /reels/:reelId/save": { path: "/reels/reel-1/save", body: {} },
    "DELETE /reels/:reelId/save": { path: "/reels/reel-1/save", body: {} },
    "PUT /events/:eventId/attendance": { path: "/events/ev-past/attendance", body: {} },
    "DELETE /events/:eventId/attendance": { path: "/events/ev-past/attendance", body: {} },
    "PUT /events/:eventId/review": {
      path: "/events/ev-past/review",
      body: { rating: 5, newcomerFriendly: "yes", wasWelcomed: true, wouldReturn: true },
    },
    "POST /notices/read": { path: "/notices/read", body: { upTo: "zz" } },
    "POST /devices": { path: "/devices", body: { expoPushToken: "ExponentPushToken[inflight0000000000000]", platform: "android" } },
    "PUT /events/:eventId/save": { path: "/events/ev-1/save", body: {} },
    "DELETE /events/:eventId/save": { path: "/events/ev-1/save", body: {} },
    "PUT /organisers/:organiserId/follow": { path: "/organisers/org-1/follow", body: {} },
    "DELETE /organisers/:organiserId/follow": { path: "/organisers/org-1/follow", body: {} },
    "PUT /series/:seriesId/follow": { path: "/series/ser-1/follow", body: {} },
    "DELETE /series/:seriesId/follow": { path: "/series/ser-1/follow", body: {} },
    "POST /events/:eventId/click": { path: "/events/ev-1/click", body: {} },
    "PUT /events/:eventId/booking": { path: "/events/ev-1/booking", body: { booked: true } },
    "PUT /events/:eventId/rsvp": { path: "/events/ev-chat/rsvp", body: { share: true } },
    "DELETE /events/:eventId/rsvp": { path: "/events/ev-chat/rsvp", body: {} },
    "PUT /events/:eventId/going-alone": { path: "/events/ev-1/going-alone", body: { tellHost: true } },
    "DELETE /events/:eventId/going-alone": { path: "/events/ev-1/going-alone", body: {} },
    "POST /stats": {
      path: "/stats",
      body: { id: "3f0f8a52-7c1f-4a52-9f0e-2f4f7f0f5a11", views: [{ kind: "event", id: "ev-1", source: "home" }], searches: [] },
    },
    "PUT /me/location": { path: "/me/location", body: { lat: 17.4486, lng: 78.3908, accuracyM: 12 } },
    "DELETE /me/location": { path: "/me/location", body: {} },
  };
  const bytesOf = (body: unknown) => (body instanceof Uint8Array ? body : JSON.stringify(body));

  async function world() {
    const t = await testApp();
    const at = t.clock().toISOString();
    seedShow(t.db, { id: "ev-1", startsAt: new Date(t.clock().getTime() + 48 * 60 * MINUTE).toISOString() });
    seedShow(t.db, { id: "ev-past", startsAt: new Date(t.clock().getTime() - 24 * 60 * MINUTE).toISOString() });
    t.db.exec("UPDATE event SET booking_url = 'https://tickets.example/ev-1' WHERE id = 'ev-1'");
    seedShow(t.db, { id: "ev-chat", startsAt: new Date(t.clock().getTime() + 48 * 60 * MINUTE).toISOString() });
    t.db.exec("UPDATE event SET booking_url = 'https://www.instagram.com/club' WHERE id = 'ev-chat'");
    t.db.query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES ('org-1', 'Club', 'club', ?1, ?1)").run(at);
    t.db.query("INSERT INTO series (id, organiser_id, title, created_at, updated_at) VALUES ('ser-1', 'org-1', 'S', ?1, ?1)").run(at);
    t.db.query("INSERT INTO reel (id, event_id, source, shortcode, created_at) VALUES ('reel-1', 'ev-1', 'instagram', 'AAAA1', ?)").run(at);
    return { t, who: await memberSession(t, 0) };
  }

  test("every member route that waits for a body answers 401 and leaves nothing behind", async () => {
    const waiting = appRoutes((await testApp()).app)
      .filter((route) => route.auth === "member" && route.method !== "GET")
      .map((route) => `${route.method} ${route.pattern}`)
      // These two read no body.
      .filter((route) => route !== "DELETE /devices/:deviceId" && route !== "POST /auth/sign-out");
    expect(Object.keys(CALLS).sort()).toEqual(waiting.sort());
    const wrong: unknown[] = [];
    for (const [route, { path, body }] of Object.entries(CALLS)) {
      const { t, who } = await world();
      const rawBody = heldBody(bytesOf(body), () => eraseMember(t.db, who.memberId, { kind: "self" }, t.clock()));
      const { status } = await t.call(route.split(" ")[0] as string, path, { token: who.token, rawBody });
      const left = ["member_location", "outbound_click", "view_log", "view_salt", "device"].filter(
        (table) => t.db.query(`SELECT 1 FROM ${table}`).get() !== null,
      );
      const named = whereFound(t, who.memberId).sort().join();
      if (status !== 401 || left.length > 0 || named !== "consent_record.member_id,member.id") wrong.push([route, status, left, named]);
    }
    expect(wrong).toEqual([]);
  });

  test("the check and the write are one step: whenever the erase comes, no place is left behind", async () => {
    for (let ticks = 0; ticks < 12; ticks++) {
      const { t, who } = await world();
      const erase = async () => {
        for (let i = 0; i < ticks; i++) await null;
        eraseMember(t.db, who.memberId, { kind: "self" }, t.clock());
      };
      const { path, body } = CALLS["PUT /me/location"]!;
      let erased = Promise.resolve();
      const rawBody = heldBody(bytesOf(body), () => {
        erased = erase();
      });
      await t.call("PUT", path, { token: who.token, rawBody });
      await erased;
      expect([ticks, t.db.query("SELECT * FROM member_location").all()]).toEqual([ticks, []]);
    }
  });

  test("a sign-out while a photo is being stored keeps the old photo and drops the new file", async () => {
    const { t, who } = await world();
    const [old] = await storeFiles(t, who.memberId, 1);
    const put = t.app.store.put.bind(t.app.store);
    let added = "";
    t.app.store.put = async (key, ...rest) => {
      added = key;
      await put(key, ...rest);
      expect((await t.call("POST", "/auth/sign-out", { token: who.token })).status).toBe(204);
    };
    expect((await t.call("PUT", "/me/photo", { token: who.token, rawBody: makePng(8, 8) })).status).toBe(401);
    expect(t.db.query("SELECT photo_key FROM member_private").all()).toEqual([{ photo_key: old as string }]);
    expect([await t.app.store.get(added), (await t.app.store.get(old as string)) !== null]).toEqual([null, true]);
  });
});
