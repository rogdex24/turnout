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
  addReel(t.db, "ev-gone", "GONE01", now);
  const me = await memberSession(t, 0);
  const feed = async (query = "") =>
    reelFeedResponseSchema.parse(await (await t.call("GET", `/reels${query}`, { token: me.token })).json());
  return { t, me, ids, feed };
}

describe("reels", () => {
  test("the feed lists reels of shows still to come, newest first, with the show", async () => {
    const { feed } = await reelWorld();
    const body = await feed();
    expect(body.reels.map((r) => r.shortcode)).toEqual(["AAAAA3", "AAAAA2", "AAAAA1"]);
    expect(body.reels[0]).toMatchObject({ source: "instagram", showId: "ev-soon", showTitle: "Soon show", saved: false });
    expect(body.next).toBeNull();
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

  test("erasing a member removes their saves", async () => {
    const { t, me, ids } = await reelWorld();
    await t.call("PUT", `/reels/${ids[0]}/save`, { token: me.token });
    eraseMember(t.db, me.memberId, { kind: "self" }, t.clock());
    expect(t.db.query("SELECT COUNT(*) AS n FROM reel_save").get()).toEqual({ n: 0 });
  });
});
