import type { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { runTickerPass } from "../src/app-api/index.js";
import { createPlan } from "../src/social/plans.js";
import { addTicket, lateTickets } from "../src/social/tickets.js";
import { testApp } from "./appHelpers.js";
import { SHOW_START, seedMember, seedShow } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

const HOUR = 3_600_000;
const NOW = new Date("2026-11-01T06:00:00Z");
// The plan's lock (T-24h), where a still pending ticket ends it as late_review.
const LOCK = Date.parse(SHOW_START) - 24 * HOUR;

/** A plan whose ticket the operator has not looked at yet. */
function pendingTicket(db: Database, eventId: string): void {
  const made = createPlan(db, { memberId: seedMember(db, NOW), eventId, groupType: "open", now: NOW });
  if (!made.ok) throw new Error(made.error);
  const sent = addTicket(db, {
    plan: made.plan,
    objectKey: `t/${made.plan.id}`,
    mime: "image/jpeg",
    bytes: 1,
    sha256: made.plan.id,
    now: NOW,
  });
  if (!sent.ok) throw new Error(sent.error);
}

test("nothing pending gives no late ticket", () => {
  const db = memoryDb();
  seedShow(db, { id: "show-a" });
  expect(lateTickets(db, new Date(LOCK - HOUR))).toBeNull();
});

test("a pending ticket is on time until two hours before the lock, then late with the earliest lock, also once past it", () => {
  const db = memoryDb();
  seedShow(db, { id: "show-a" });
  seedShow(db, { id: "show-b", startsAt: new Date(Date.parse(SHOW_START) + 5 * HOUR).toISOString() });
  pendingTicket(db, "show-a");
  pendingTicket(db, "show-b");
  expect(lateTickets(db, new Date(LOCK - 2 * HOUR - 1))).toBeNull();
  expect(lateTickets(db, new Date(LOCK - 2 * HOUR))).toEqual({ count: 1, earliestLockAt: new Date(LOCK).toISOString() });
  expect(lateTickets(db, new Date(LOCK + 4 * HOUR))).toEqual({ count: 2, earliestLockAt: new Date(LOCK).toISOString() });
});

test("the ticker sends one queue_tickets alert with the count and the lock, and no member id", async () => {
  const t = await testApp();
  seedShow(t.db, { id: "show-a" });
  pendingTicket(t.db, "show-a");
  t.clock.set(new Date(LOCK - HOUR));
  await runTickerPass(t.app, "test-holder");
  const queue = t.alerts.sent.filter((a) => a.kind === "queue_tickets");
  expect(queue).toEqual([
    {
      kind: "queue_tickets",
      text: `1 ticket proof is still pending; the first plan ends as late_review at ${new Date(LOCK).toISOString()}.`,
    },
  ]);
  const ids = t.db.query("SELECT id FROM member").all() as { id: string }[];
  for (const { id } of ids) expect(queue[0]?.text).not.toContain(id);
});
