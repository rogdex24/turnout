import { describe, expect, test } from "bun:test";
import { reelFeedResponseSchema } from "@turnout/contract/app/reels";
import { eraseMember } from "../src/social/deletion.js";
import { addReel, listReels } from "../src/social/reels.js";
import { testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { seedShow } from "./helpers/socialFixture.js";

const HOUR = 3_600_000;

async function reelWorld() {
  const t = await testApp();
  const now = t.clock();
  const later = new Date(now.getTime() + 48 * HOUR).toISOString();
  const past = new Date(now.getTime() - 2 * HOUR).toISOString();
  seedShow(t.db, { id: "ev-soon", title: "Soon show", startsAt: later });
  seedShow(t.db, { id: "ev-gone", title: "Gone show", startsAt: past });
  // Created one millisecond apart: the feed is newest first.
  const ids: string[] = ["AAAAA1", "AAAAA2", "AAAAA3"].map((code, index) =>
    addReel(t.db, "ev-soon", code, new Date(now.getTime() + index)),
  );
  const goneId = addReel(t.db, "ev-gone", "GONE01", now);
  const me = await memberSession(t, 0);
  const feed = async (query = "") =>
    reelFeedResponseSchema.parse(await (await t.call("GET", `/reels${query}`, { token: me.token })).json());
  return { t, me, ids, goneId, feed };
}

describe("reels", () => {
  test("the feed lists reels of shows still to come, newest first, with the show", async () => {
    const { feed } = await reelWorld();
    const body = await feed();
    expect(body.reels.map((r) => r.shortcode)).toEqual(["AAAAA3", "AAAAA2", "AAAAA1"]);
    expect(body.reels[0]).toMatchObject({ source: "instagram", eventId: "ev-soon", eventTitle: "Soon show", saved: false, hostId: null });
    expect(body.next).toBeNull();
  });

  test("a reel carries its event's host, so the app can say whose reel was watched", async () => {
    const { t, feed } = await reelWorld();
    const at = t.clock().toISOString();
    t.db.query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES ('org-1', 'Club', 'club', ?, ?)").run(at, at);
    t.db.query("UPDATE event SET organiser_id = 'org-1' WHERE id = 'ev-soon'").run();
    expect((await feed()).reels.map((r) => r.hostId)).toEqual(["org-1", "org-1", "org-1"]);
  });

  test("pages on the cursor", async () => {
    const { t, me, ids } = await reelWorld();
    const first = listReels(t.db, me.memberId, undefined, t.clock(), 2);
    expect(first.reels.map((r) => r.id)).toEqual(ids.slice(1).reverse());
    expect(first.next).toBe(ids[1] as string);
    const second = listReels(t.db, me.memberId, first.next ?? undefined, t.clock(), 2);
    expect(second.reels.map((r) => r.id)).toEqual(ids.slice(0, 1));
    expect(second.next).toBeNull();
  });

  test("a save shows in the feed, repeats are fine, and an unknown reel is a 404", async () => {
    const { t, me, ids, feed } = await reelWorld();
    const path = `/reels/${ids[0]}/save`;
    expect((await t.call("PUT", path, { token: me.token })).status).toBe(204);
    expect((await t.call("PUT", path, { token: me.token })).status).toBe(204);
    expect((await feed()).reels.find((r) => r.id === ids[0])?.saved).toBe(true);
    expect((await t.call("DELETE", path, { token: me.token })).status).toBe(204);
    expect((await feed()).reels.find((r) => r.id === ids[0])?.saved).toBe(false);
    expect((await t.call("PUT", "/reels/nope/save", { token: me.token })).status).toBe(404);
  });

  test("needs a session and a strict query", async () => {
    const { t, me } = await reelWorld();
    expect((await t.call("GET", "/reels")).status).toBe(401);
    expect((await t.call("GET", "/reels?limit=5", { token: me.token })).status).toBe(400);
  });

  test("a save needs a reel the feed shows, an unsave does not", async () => {
    const { t, me, goneId } = await reelWorld();
    t.db.query("INSERT INTO reel_save (member_id, reel_id, created_at) VALUES (?, ?, ?)").run(me.memberId, goneId, t.clock().toISOString());
    expect((await t.call("PUT", `/reels/${goneId}/save`, { token: me.token })).status).toBe(404);
    expect((await t.call("DELETE", `/reels/${goneId}/save`, { token: me.token })).status).toBe(204);
    expect(t.db.query("SELECT COUNT(*) AS n FROM reel_save").get()).toEqual({ n: 0 });
  });

  test("save and unsave refuse a query or a body", async () => {
    const { t, me, ids } = await reelWorld();
    const path = `/reels/${ids[0]}/save`;
    expect((await t.call("PUT", `${path}?saved=1`, { token: me.token })).status).toBe(400);
    expect((await t.call("PUT", path, { token: me.token, body: { saved: true } })).status).toBe(400);
    expect((await t.call("DELETE", path, { token: me.token, body: { x: 1 } })).status).toBe(400);
    expect((await t.call("PUT", path, { token: me.token, body: {} })).status).toBe(204);
  });

  test("a date-only show stays in the feed until its IST day ends, flagged all day", async () => {
    const { t, me, feed } = await reelWorld();
    // The clock reads 11:30 IST on 2026-10-27; the show is stored at that day's IST midnight.
    seedShow(t.db, { id: "ev-day", title: "Day show", startsAt: "2026-10-26T18:30:00.000Z", timeKind: "date-only" });
    addReel(t.db, "ev-day", "DAYDAY", t.clock());
    const today = (await feed()).reels.find((r) => r.shortcode === "DAYDAY");
    expect(today).toMatchObject({ eventId: "ev-day", isAllDay: true });
    expect((await feed()).reels.find((r) => r.shortcode === "AAAAA1")?.isAllDay).toBe(false);
    t.clock.advance(13 * HOUR); // 00:30 IST on the 28th
    expect(listReels(t.db, me.memberId, undefined, t.clock()).reels.find((r) => r.shortcode === "DAYDAY")).toBeUndefined();
  });

  test("erasing a member removes their saves", async () => {
    const { t, me, ids } = await reelWorld();
    await t.call("PUT", `/reels/${ids[0]}/save`, { token: me.token });
    eraseMember(t.db, me.memberId, { kind: "self" }, t.clock());
    expect(t.db.query("SELECT COUNT(*) AS n FROM reel_save").get()).toEqual({ n: 0 });
  });
});
