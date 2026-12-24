import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { adminFilesFromEnv } from "../src/admin/files.js";
import type { AdminContext } from "../src/admin/server.js";
import { apiResponse } from "../src/admin/server.js";
import { listReels, setReelSaved } from "../src/social/reels.js";
import { memoryStore } from "../src/utils/objectStore.js";
import { seedMember, seedShow } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

const NOW = new Date("2026-10-27T06:00:00.000Z");
const TOKEN = "admin-token-for-tests";

interface Rig {
  db: Database;
  call(method: string, path: string, body?: unknown, headers?: Record<string, string>): Promise<Response>;
  /** The same call with the bearer token. */
  authed(method: string, path: string, body?: unknown): Promise<Response>;
}

function rig(): Rig {
  const db = memoryDb();
  const ctx: AdminContext = {
    read: db,
    write: db,
    agentRunsDir: "/nonexistent",
    token: TOKEN,
    files: { store: memoryStore({ now: () => NOW, link: (key) => key }) },
    now: () => NOW,
    startRun: () => ({ runId: "r", logPath: "x" }),
  };
  const call: Rig["call"] = (method, path, body, headers = {}) =>
    apiResponse(
      ctx,
      new Request(`http://127.0.0.1:3001${path}`, {
        method,
        headers: body === undefined ? headers : { "content-type": "application/json", ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
  return { db, call, authed: (method, path, body) => call(method, path, body, { authorization: `Bearer ${TOKEN}` }) };
}

const actions = (db: Database) =>
  db.query("SELECT action, subject_kind AS subjectType, subject_id AS subjectId, detail FROM operator_action ORDER BY id").all() as {
    action: string;
    subjectType: string;
    subjectId: string;
    detail: string | null;
  }[];

const clearActions = (db: Database) => db.query("DELETE FROM operator_action").run();

describe("admin files", () => {
  test("the store comes from the same settings as the app API, and is off for the memory store or incomplete S3 settings", () => {
    expect(adminFilesFromEnv({})).not.toBeNull();
    expect(adminFilesFromEnv({ OBJECT_STORE: "memory" })).toBeNull();
    expect(adminFilesFromEnv({ OBJECT_STORE: "s3", S3_BUCKET: "b" })).toBeNull();
    expect(adminFilesFromEnv({ OBJECT_STORE: "s3", S3_BUCKET: "b", S3_ACCESS_KEY_ID: "k", S3_SECRET_ACCESS_KEY: "s" })).not.toBeNull();
  });
});

describe("the reel routes need the token", () => {
  test("every one answers 401 without it", async () => {
    const r = rig();
    const routes: [string, string][] = [
      ["GET", "/api/reels"],
      ["POST", "/api/reels"],
      ["POST", "/api/reels/x/unpublish"],
    ];
    for (const [method, path] of routes) expect((await r.call(method, path)).status).toBe(401);
  });

  test("the go-together routes are gone", async () => {
    const r = rig();
    for (const path of ["/api/tickets", "/api/handles", "/api/shows", "/api/reports", "/api/funnel"])
      expect([path, (await r.authed("GET", path)).status]).toEqual([path, 404]);
  });
});

describe("reels", () => {
  test("the operator adds a reel by link, sees it on the feed, and takes it down; each write leaves an action row", async () => {
    const r = rig();
    seedShow(r.db, { id: "ev-reel", title: "Reel show" });
    const member = seedMember(r.db, NOW);
    clearActions(r.db);
    const added = await r.authed("POST", "/api/reels", { eventId: "ev-reel", link: "https://www.instagram.com/reel/ABCDE12/?igsh=x" });
    expect(added.status).toBe(201);
    const { reelId } = (await added.json()) as { reelId: string };
    expect(listReels(r.db, member, undefined, NOW).reels.map((x) => x.shortcode)).toEqual(["ABCDE12"]);
    const listed = (await (await r.authed("GET", "/api/reels")).json()) as {
      reels: { id: string; onFeed: boolean; unpublishedAt: string | null }[];
    };
    expect(listed.reels).toEqual([expect.objectContaining({ id: reelId, onFeed: true, unpublishedAt: null })]);
    setReelSaved(r.db, member, reelId, true, NOW);

    expect((await r.authed("POST", `/api/reels/${reelId}/unpublish`)).status).toBe(200);
    expect(listReels(r.db, member, undefined, NOW).reels).toEqual([]);
    expect(setReelSaved(r.db, member, reelId, true, NOW)).toBe(false);
    expect(setReelSaved(r.db, member, reelId, false, NOW)).toBe(true);
    expect((await r.authed("POST", `/api/reels/${reelId}/unpublish`)).status).toBe(200);
    expect(actions(r.db).map((a) => [a.action, a.subjectType, a.subjectId])).toEqual([
      ["reel_publish", "reel", reelId],
      ["reel_unpublish", "reel", reelId],
    ]);

    // The same link again publishes it again.
    expect((await r.authed("POST", "/api/reels", { eventId: "ev-reel", link: "ABCDE12" })).status).toBe(201);
    expect(listReels(r.db, member, undefined, NOW).reels.map((x) => x.id)).toEqual([reelId]);
  });

  test("a bad link, an unknown or unlisted show, a reel on another show and an unknown reel are refused", async () => {
    const r = rig();
    seedShow(r.db, { id: "ev-a" });
    seedShow(r.db, { id: "ev-b" });
    r.db.query("UPDATE event SET state = 'delisted' WHERE id = 'ev-b'").run();
    seedShow(r.db, { id: "ev-c" });
    clearActions(r.db);
    expect((await r.authed("POST", "/api/reels", { eventId: "ev-a", link: "https://example.test/reel/ABCDE12" })).status).toBe(400);
    expect((await r.authed("POST", "/api/reels", { eventId: "ev-a", link: "ABC" })).status).toBe(400);
    expect((await r.authed("POST", "/api/reels", { eventId: "ev-a", link: "ABCDE12", extra: 1 })).status).toBe(400);
    expect((await r.authed("POST", "/api/reels", { eventId: "nope", link: "ABCDE12" })).status).toBe(409);
    expect((await r.authed("POST", "/api/reels", { eventId: "ev-b", link: "ABCDE12" })).status).toBe(409);
    expect((await r.authed("POST", "/api/reels", { eventId: "ev-a", link: "ABCDE12" })).status).toBe(201);
    expect((await r.authed("POST", "/api/reels", { eventId: "ev-c", link: "ABCDE12" })).status).toBe(409);
    expect((await r.authed("POST", "/api/reels/nope/unpublish")).status).toBe(404);
    expect(actions(r.db).map((a) => a.action)).toEqual(["reel_publish"]);
  });
});
