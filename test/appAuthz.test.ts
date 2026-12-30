import { describe, expect, test } from "bun:test";
import { errorBodySchema } from "@turnout/contract/app/errors";
import { appRoutes } from "../src/app-api/routes/index.js";
import { PHONES, type TestApp, testApp } from "./appHelpers.js";
import { memberSession, type Session } from "./helpers/appFixture.js";

/**
 * The authorization matrix for the app routes. The row list is checked against the route table in both directions, so a route added
 * without a row fails here, and a row for a route that is gone fails too.
 */
interface Row {
  method: string;
  pattern: string;
  /** A concrete path under the API base. */
  path: string;
  auth: "member" | "none";
  /** What a caller with no credentials gets. For a public route this is the route's own answer to an empty request. */
  anonymous: number;
}

const ROWS: Row[] = [
  { method: "GET", pattern: "/health", path: "/health", auth: "none", anonymous: 200 },
  { method: "GET", pattern: "/config", path: "/config", auth: "none", anonymous: 200 },
  { method: "POST", pattern: "/auth/otp", path: "/auth/otp", auth: "none", anonymous: 400 },
  { method: "GET", pattern: "/auth/otp/:challengeId", path: "/auth/otp/01hzzzzzzzzzzzzzzzzzzzzzzz", auth: "none", anonymous: 404 },
  { method: "POST", pattern: "/auth/otp/verify", path: "/auth/otp/verify", auth: "none", anonymous: 400 },
  { method: "POST", pattern: "/auth/refresh", path: "/auth/refresh", auth: "none", anonymous: 400 },
  { method: "POST", pattern: "/auth/sign-out", path: "/auth/sign-out", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/webhooks/whatsapp", path: "/webhooks/whatsapp", auth: "none", anonymous: 403 },
  { method: "POST", pattern: "/webhooks/whatsapp", path: "/webhooks/whatsapp", auth: "none", anonymous: 401 },
  { method: "GET", pattern: "/files/*", path: "/files/photos/someone/x.jpg", auth: "none", anonymous: 404 },
  { method: "GET", pattern: "/me", path: "/me", auth: "member", anonymous: 401 },
  { method: "PATCH", pattern: "/me/profile", path: "/me/profile", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/me/photo", path: "/me/photo", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/me/photo", path: "/me/photo", auth: "member", anonymous: 401 },
  { method: "POST", pattern: "/me/consent", path: "/me/consent", auth: "member", anonymous: 401 },
  { method: "POST", pattern: "/me/delete-code", path: "/me/delete-code", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/me", path: "/me", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/reels", path: "/reels", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/reels/:reelId/save", path: "/reels/r1/save", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/reels/:reelId/save", path: "/reels/r1/save", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/events/:eventId/attendance", path: "/events/e1/attendance", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/events/:eventId/attendance", path: "/events/e1/attendance", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/me/passport", path: "/me/passport", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/events/:eventId/review", path: "/events/e1/review", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/events/:eventId/reviews", path: "/events/e1/reviews", auth: "none", anonymous: 404 },
  { method: "PUT", pattern: "/events/:eventId/save", path: "/events/e1/save", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/events/:eventId/save", path: "/events/e1/save", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/events/:eventId/going-alone", path: "/events/e1/going-alone", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/events/:eventId/going-alone", path: "/events/e1/going-alone", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/events/:eventId/going-alone", path: "/events/e1/going-alone", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/events/:eventId/rsvp", path: "/events/e1/rsvp", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/events/:eventId/rsvp", path: "/events/e1/rsvp", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/events/:eventId/rsvp", path: "/events/e1/rsvp", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/saves", path: "/saves", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/organisers/:organiserId/follow", path: "/organisers/o1/follow", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/organisers/:organiserId/follow", path: "/organisers/o1/follow", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/series/:seriesId/follow", path: "/series/s1/follow", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/series/:seriesId/follow", path: "/series/s1/follow", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/follows", path: "/follows", auth: "member", anonymous: 401 },
  { method: "POST", pattern: "/events/:eventId/click", path: "/events/e1/click", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/events/:eventId/booking", path: "/events/e1/booking", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/events/:eventId/booking", path: "/events/e1/booking", auth: "member", anonymous: 401 },
  { method: "POST", pattern: "/stats", path: "/stats", auth: "member", anonymous: 401 },
  { method: "PUT", pattern: "/me/location", path: "/me/location", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/me/location", path: "/me/location", auth: "member", anonymous: 401 },
  { method: "GET", pattern: "/notices", path: "/notices", auth: "member", anonymous: 401 },
  { method: "POST", pattern: "/notices/read", path: "/notices/read", auth: "member", anonymous: 401 },
  { method: "POST", pattern: "/devices", path: "/devices", auth: "member", anonymous: 401 },
  { method: "DELETE", pattern: "/devices/:deviceId", path: "/devices/01hzzzzzzzzzzzzzzzzzzzzzzz", auth: "member", anonymous: 401 },
  // The staging routes: they answer 404 without the token, so a production-like caller cannot tell they exist.
  { method: "POST", pattern: "/__test/otp", path: "/__test/otp", auth: "none", anonymous: 404 },
  { method: "POST", pattern: "/__test/clock", path: "/__test/clock", auth: "none", anonymous: 404 },
  { method: "POST", pattern: "/__test/limits", path: "/__test/limits", auth: "none", anonymous: 404 },
  // The capture routes take the e2e build's project key instead of the token, so a post without it is 404 too.
  { method: "POST", pattern: "/__test/posthog/batch", path: "/__test/posthog/batch", auth: "none", anonymous: 404 },
  { method: "POST", pattern: "/__test/posthog/capture", path: "/__test/posthog/capture", auth: "none", anonymous: 404 },
  { method: "POST", pattern: "/__test/posthog/e", path: "/__test/posthog/e", auth: "none", anonymous: 404 },
  { method: "GET", pattern: "/__test/posthog/events", path: "/__test/posthog/events", auth: "none", anonymous: 404 },
  { method: "POST", pattern: "/__test/posthog/reset", path: "/__test/posthog/reset", auth: "none", anonymous: 404 },
];

const errorOf = async (response: Response) => errorBodySchema.parse(await response.json()).error;
const memberRows = ROWS.filter((row) => row.auth === "member");
const send = (t: TestApp, row: Row, token?: string) => t.call(row.method, row.path, { token, body: row.method === "GET" ? undefined : {} });

describe("authorization matrix, anonymous and bad credentials", () => {
  test("every route in the table has a row and every row has a route", async () => {
    const t = await testApp();
    const inTable = appRoutes(t.app).map((route) => `${route.method} ${route.pattern} ${route.auth}`);
    const inRows = ROWS.map((row) => `${row.method} ${row.pattern} ${row.auth}`);
    expect([...inRows].sort()).toEqual([...inTable].sort());
  });

  test("a caller with no credentials gets the row's answer, and a member route never runs its handler", async () => {
    const t = await testApp();
    for (const row of ROWS) {
      const response = await send(t, row);
      expect([row.method, row.pattern, response.status]).toEqual([row.method, row.pattern, row.anonymous]);
      if (row.auth === "member") expect((await errorOf(response)).code).toBe("unauthorized");
    }
  });

  test("a made-up, malformed or foreign-signed token is 401 on every member route", async () => {
    const t = await testApp();
    const other = await testApp();
    const foreign = (await other.signIn(PHONES[0] as string)).accessToken;
    for (const token of ["not-a-token", "a.b.c", foreign]) {
      for (const row of memberRows) {
        const response = await send(t, row, token);
        expect([row.method, row.pattern, response.status]).toEqual([row.method, row.pattern, 401]);
      }
    }
  });

  test("an expired access token is 401 on every member route", async () => {
    const t = await testApp();
    const { accessToken } = await t.signIn(PHONES[1] as string);
    t.clock.advance(16 * 60 * 1000);
    for (const row of memberRows) expect((await send(t, row, accessToken)).status).toBe(401);
  });

  test("a suspended member is 403 account_suspended on every member route; a banned member is 401", async () => {
    const t = await testApp();
    const { accessToken } = await t.signIn(PHONES[2] as string);
    t.db
      .query("UPDATE member SET state = 'suspended' WHERE id = (SELECT member_id FROM member_private WHERE phone = ?)")
      .run(PHONES[2] as string);
    for (const row of memberRows) {
      if (row.pattern === "/auth/sign-out") continue; // signing out must keep working for anyone holding a session
      if (row.pattern === "/me/delete-code" || (row.method === "DELETE" && row.pattern === "/me")) continue; // a suspended member may erase themselves
      const response = await send(t, row, accessToken);
      expect([row.method, row.pattern, response.status, (await errorOf(response)).code]).toEqual([
        row.method,
        row.pattern,
        403,
        "account_suspended",
      ]);
    }
    t.db
      .query("UPDATE member SET state = 'banned' WHERE id = (SELECT member_id FROM member_private WHERE phone = ?)")
      .run(PHONES[2] as string);
    for (const row of memberRows) {
      const response = await send(t, row, accessToken);
      expect([row.method, row.pattern, response.status]).toEqual([row.method, row.pattern, 401]);
    }
  });

  test("a member sees only their own record: a second member's token never returns the first member's data", async () => {
    const t = await testApp();
    const first = await t.signIn(PHONES[3] as string);
    const second = await t.signIn(PHONES[4] as string);
    const firstMe = (await (await t.call("GET", "/me", { token: first.accessToken })).json()) as { phoneLast4: string };
    const secondMe = (await (await t.call("GET", "/me", { token: second.accessToken })).json()) as { phoneLast4: string };
    expect(firstMe.phoneLast4).toBe((PHONES[3] as string).slice(-4));
    expect(secondMe.phoneLast4).toBe((PHONES[4] as string).slice(-4));
  });
});

/** Two signed-in members. */
async function world(): Promise<{ t: TestApp; a: Session; b: Session }> {
  const t = await testApp();
  return { t, a: await memberSession(t, 0), b: await memberSession(t, 1) };
}

describe("authorization matrix, accounts, devices and the staging routes", () => {
  test("a sign-in challenge cannot confirm a deletion: 403 for its owner, 400 for anyone else, and both accounts stay", async () => {
    const w = await world();
    const [me, other] = [w.a, w.b];
    const signIn = await w.t.call("POST", "/auth/otp", { body: { phone: other.phone, purpose: "sign_in" } });
    const { challengeId } = (await signIn.json()) as { challengeId: string };
    const code = w.t.sender.lastCode(other.phone) as string;
    const own = await w.t.call("DELETE", "/me", { token: other.token, body: { challengeId, code } });
    expect(own.status).toBe(403);
    expect((await errorOf(own)).code).toBe("forbidden");
    // a challenge that is not the caller's is refused as a wrong code and deletes nothing
    expect((await w.t.call("DELETE", "/me", { token: me.token, body: { challengeId, code } })).status).toBe(400);
    expect(w.t.db.query("SELECT state AS status FROM member WHERE id IN (?, ?)").all(me.memberId, other.memberId)).toEqual([
      { status: "active" },
      { status: "active" },
    ]);
  });

  test("another member's device is the same 404 as a missing one, and the device stays", async () => {
    const w = await world();
    const [owner, other] = [w.a, w.b];
    const registered = await w.t.call("POST", "/devices", {
      token: owner.token,
      body: { expoPushToken: "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]", platform: "android" },
    });
    const { deviceId } = (await registered.json()) as { deviceId: string };
    const foreign = await w.t.call("DELETE", `/devices/${deviceId}`, { token: other.token });
    const missing = await w.t.call("DELETE", "/devices/01hzzzzzzzzzzzzzzzzzzzzzzz", { token: other.token });
    expect([foreign.status, missing.status]).toEqual([404, 404]);
    expect(await foreign.json()).toEqual(await missing.json());
    expect(w.t.db.query("SELECT COUNT(*) AS n FROM device").get()).toEqual({ n: 1 });
  });

  test("a production app has no staging route in its table, so each answers the generic 404", async () => {
    const t = await testApp();
    const production = { ...t.app, config: { ...t.app.config, env: "production" as const } };
    const patterns = appRoutes(production).map((route) => route.pattern);
    expect(patterns.filter((pattern) => pattern.startsWith("/__test"))).toEqual([]);
    for (const row of ROWS.filter((r) => r.pattern.startsWith("/__test"))) {
      const response = await send({ ...t, app: production } as TestApp, row);
      expect([row.pattern, response.status]).toEqual([row.pattern, 404]);
    }
  });
});
