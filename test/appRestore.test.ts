import { expect, test } from "bun:test";
import { afterRestore } from "../src/app-api/index.js";
import { testApp } from "./appHelpers.js";
import { cleanPng } from "./fixtures/tickets/index.js";
import { memberSession } from "./helpers/appFixture.js";

test("after a restore every session ends and a lost photo is cleared", async () => {
  const t = await testApp();
  const lost = await memberSession(t, 0);
  const kept = await memberSession(t, 1);
  const keptPhoto = `photos/${kept.memberId}.jpg`;
  // The photo of `lost` was never stored here, so the restored database points at a file the store does not have.
  await t.app.store.put(keptPhoto, cleanPng(), "image/png");

  expect(await afterRestore(t.app)).toEqual({ sessionsRevoked: 2, photosCleared: 1 });

  expect((await t.call("GET", "/me", { token: kept.token })).status).toBe(401);
  const photo = (id: string) =>
    (t.db.query("SELECT photo_key FROM member_private WHERE member_id = ?").get(id) as { photo_key: string | null }).photo_key;
  expect(photo(lost.memberId)).toBeNull();
  expect(photo(kept.memberId)).toBe(keptPhoto);
  // A second run finds nothing left to do.
  expect(await afterRestore(t.app)).toEqual({ sessionsRevoked: 0, photosCleared: 0 });
});
