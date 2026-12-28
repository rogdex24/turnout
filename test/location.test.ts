import { describe, expect, test } from "bun:test";
import * as contract from "@turnout/contract";
import type { ZodType } from "zod";
import { appRoutes } from "../src/app-api/routes/index.js";
import { eraseMember } from "../src/social/deletion.js";
import { siteResponse } from "../src/web/index.js";
import { type TestApp, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { memoryDb } from "./helpers.js";

/** A path for a route pattern, with each parameter filled in. */
const fill = (pattern: string): string => pattern.replace(/:[A-Za-z]+/g, "x1").replace("*", "photos/x.jpg");

const LAT = 31.4159;
const LNG = 27.1828;
/** What a stored copy would hold, exact or rounded. */
const NEEDLES = ["31.41", "27.18"];
/** The schemas an app request is read through: a body, a patch, an input or a query. */
const REQUEST_SCHEMA = /(Request|Patch|Input|Query)Schema$/;
/** Not request bodies: a loose check on a phone string used inside other schemas. */
const NOT_REQUESTS = new Set(["phoneInputSchema"]);

/** Every table and column that holds the location the tests send. */
function whereFound(t: TestApp): string[] {
  const tables = t.db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
  const found: string[] = [];
  for (const { name } of tables) {
    for (const column of t.db.query(`PRAGMA table_info(${name})`).all() as { name: string }[]) {
      const matches = NEEDLES.map(
        (needle) =>
          (t.db.query(`SELECT COUNT(*) AS n FROM ${name} WHERE CAST(${column.name} AS TEXT) LIKE ?`).get(`%${needle}%`) as { n: number }).n,
      );
      if (matches.some((n) => n > 0)) found.push(`${name}.${column.name}`);
    }
  }
  return found.sort();
}

const put = (t: TestApp, token: string, body: unknown) => t.call("PUT", "/me/location", { token, body });

describe("a location is taken in one place", () => {
  test("only PUT /me/location and the public list query accept lat and lng: every other request schema refuses them by name", () => {
    const schemas = Object.entries(contract).filter(([name]) => REQUEST_SCHEMA.test(name) && !NOT_REQUESTS.has(name)) as [
      string,
      ZodType,
    ][];
    expect(schemas.length).toBeGreaterThan(10);
    const takers = schemas.filter(([, schema]) => {
      const result = schema.safeParse({ lat: LAT, lng: LNG });
      const refused = result.success ? [] : result.error.issues.flatMap((issue) => (issue.code === "unrecognized_keys" ? issue.keys : []));
      return !(refused.includes("lat") && refused.includes("lng"));
    });
    expect(takers.map(([name]) => name).sort()).toEqual(["eventListQuerySchema", "locationRequestSchema"]);
  });

  test("no other route stores a location it is sent, in a body or in a query, none logs one, and a body with one is a 400", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const routes = appRoutes(t.app).filter((route) => !(route.method === "PUT" && route.pattern === "/me/location"));
    // Signing out comes last, so every other route runs with a session that works.
    const last = (pattern: string) => Number(pattern === "/auth/sign-out");
    const not400: string[] = [];
    for (const route of routes.sort((a, b) => last(a.pattern) - last(b.pattern))) {
      const token = route.auth === "member" ? who.token : undefined;
      const path = fill(route.pattern);
      if (route.method === "GET") await t.call("GET", `${path}?lat=${LAT}&lng=${LNG}`, { token });
      else {
        const { status } = await t.call(route.method, path, { token, body: { lat: LAT, lng: LNG } });
        if (status !== 400 && !route.pattern.startsWith("/__test/")) not400.push(`${route.method} ${route.pattern} ${status}`);
      }
    }
    // An unsigned webhook is refused before its body is read, and the other two read no body.
    expect(not400).toEqual(["POST /webhooks/whatsapp 401", "DELETE /devices/:deviceId 404", "POST /auth/sign-out 204"]);
    expect(whereFound(t)).toEqual([]);
    const other = await memberSession(t, 1);
    expect((await put(t, other.token, { lat: LAT, lng: LNG, accuracyM: 5 })).status).toBe(200);
    for (const needle of NEEDLES) expect(JSON.stringify(t.logs)).not.toContain(needle);
  });

  test("the public list uses a point to measure from and stores nothing", async () => {
    const t = await testApp();
    const url = `http://localhost/api/events?lat=${LAT}&lng=${LNG}&radius_km=5`;
    expect(siteResponse(t.db, new Request(url), t.app.now).status).toBe(200);
    expect(whereFound(t)).toEqual([]);
  });

  test("member_location is the only table about people with a place in it", () => {
    const db = memoryDb();
    const tables = db.query("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'").all() as { name: string }[];
    const placed = tables.filter(({ name }) =>
      (db.query(`PRAGMA table_info(${name})`).all() as { name: string }[]).some((c) => /(^|_)(lat|lng|latitude|longitude)$/.test(c.name)),
    );
    // The others are where the city, a venue, a place to go or a listing is, never a person.
    expect(placed.map(({ name }) => name).sort()).toEqual(["city", "city_place", "listing", "member_location", "venue"]);
    db.close();
  });
});

describe("PUT and DELETE /me/location", () => {
  const row = (t: TestApp) => t.db.query("SELECT * FROM member_location").all();

  test("keeps the latest place only, rounded to three decimals whatever was sent, and answers its area", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    const first = await put(t, who.token, { lat: 17.440123, lng: 78.348987, accuracyM: 8.5 });
    expect([first.status, await first.json()]).toEqual([200, { area: "gachibowli" }]);
    expect(row(t)).toEqual([
      { member_id: who.memberId, lat: 17.44, lng: 78.349, accuracy_m: 8.5, area: "gachibowli", at: t.clock().toISOString() },
    ]);
    t.clock.advance(60_000);
    expect(await (await put(t, who.token, { lat: LAT, lng: LNG, accuracyM: null })).json()).toEqual({ area: "outside" });
    expect(row(t)).toEqual([
      { member_id: who.memberId, lat: 31.416, lng: 27.183, accuracy_m: null, area: "outside", at: t.clock().toISOString() },
    ]);
    expect(whereFound(t)).toEqual(["member_location.lat", "member_location.lng"]);
    // In the city but near no area we name.
    expect(await (await put(t, who.token, { lat: 17.3, lng: 78.6, accuracyM: 20 })).json()).toEqual({ area: "other" });
  });

  test("DELETE forgets it, and a repeat is fine", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    await put(t, who.token, { lat: LAT, lng: LNG, accuracyM: 5 });
    expect((await t.call("DELETE", "/me/location", { token: who.token })).status).toBe(204);
    expect((await t.call("DELETE", "/me/location", { token: who.token, body: {} })).status).toBe(204);
    expect(row(t)).toEqual([]);
  });

  test("it is gone after the account is erased, although the member row stays", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    await put(t, who.token, { lat: LAT, lng: LNG, accuracyM: 5 });
    expect(eraseMember(t.db, who.memberId, { kind: "self" }, t.clock()).ok).toBe(true);
    expect(whereFound(t)).toEqual([]);
  });

  test("a bad place, an extra field and a query are a 400, and a loop is a 429", async () => {
    const t = await testApp();
    const who = await memberSession(t, 0);
    for (const body of [
      { lat: 91, lng: LNG, accuracyM: 5 },
      { lat: "17.4", lng: LNG, accuracyM: 5 },
      { lat: LAT, lng: LNG },
      { lat: LAT, lng: LNG, accuracyM: 5, heading: 90 },
    ])
      expect((await put(t, who.token, body)).status).toBe(400);
    expect((await t.call("PUT", `/me/location?lat=${LAT}`, { token: who.token, body: { lat: LAT, lng: LNG, accuracyM: 5 } })).status).toBe(
      400,
    );
    expect(row(t)).toEqual([]);
    const statuses = new Set<number>();
    for (let i = 0; i < 61; i++) statuses.add((await put(t, who.token, { lat: LAT, lng: LNG, accuracyM: 5 })).status);
    expect([...statuses]).toEqual([200, 429]);
  });
});
