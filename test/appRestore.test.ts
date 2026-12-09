import { expect, test } from "bun:test";
import { afterRestore } from "../src/app-api/index.js";
import { testApp } from "./appHelpers.js";
import { cleanPng } from "./fixtures/tickets/index.js";
import { makePlan, memberSession } from "./helpers/appFixture.js";
import { seedShow } from "./helpers/socialFixture.js";

test("after a restore every session ends, a lost photo is cleared, and a pending ticket whose file is lost goes back", async () => {
  const t = await testApp();
  seedShow(t.db, { id: "show-a" });
  const lost = await memberSession(t, 0);
  const kept = await memberSession(t, 1);
  const keptPhoto = `photos/${kept.memberId}.jpg`;
  await t.app.store.put(keptPhoto, cleanPng(), "image/png");
  const plan = await makePlan(t, lost, "show-a");
  expect((await t.call("PUT", `/plans/${plan.id}/ticket`, { token: lost.token, rawBody: cleanPng() })).status).toBe(200);
  // The restored database points at a ticket file the store no longer has; the photo of `lost` was never stored here.
  const ticketKey = (t.db.query("SELECT object_key FROM ticket_proof").get() as { object_key: string }).object_key;
  await t.app.store.delete(ticketKey);

  expect(await afterRestore(t.app)).toEqual({ sessionsRevoked: 2, photosCleared: 1, ticketsReturned: 1 });

  expect((await t.call("GET", "/me", { token: kept.token })).status).toBe(401);
  const photo = (id: string) =>
    (t.db.query("SELECT photo_key FROM profile WHERE member_id = ?").get(id) as { photo_key: string | null }).photo_key;
  expect(photo(lost.memberId)).toBeNull();
  expect(photo(kept.memberId)).toBe(keptPhoto);
  expect(t.db.query("SELECT status, reject_reason FROM ticket_proof").get()).toEqual({ status: "rejected", reject_reason: "unreadable" });
  expect(t.db.query("SELECT state FROM plan WHERE id = ?").get(plan.id)).toEqual({ state: "ticket_rejected" });
  expect(t.db.query("SELECT kind FROM notice WHERE member_id = ? AND kind = 'ticket_rejected'").all(lost.memberId)).toHaveLength(1);
  // A second run finds nothing left to do.
  expect(await afterRestore(t.app)).toEqual({ sessionsRevoked: 0, photosCleared: 0, ticketsReturned: 0 });
});
