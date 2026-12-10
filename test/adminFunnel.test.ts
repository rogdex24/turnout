import { expect, test } from "bun:test";
import { apiResponse } from "../src/admin/server.js";
import { funnel } from "../src/social/adminReads.js";
import { createPlan } from "../src/social/plans.js";
import { tick } from "../src/social/tick.js";
import { SHOW_START, seedMember, seedShow, waitingPlan } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

const NOW = new Date("2026-11-01T06:00:00Z");
const HOUR = 3_600_000;
const START = Date.parse(SHOW_START);
const LATER = new Date(START + 10 * 24 * HOUR).toISOString();

/**
 * Show A: four members grouped and live, three checked in, one met pair, and a fifth plan that never sent a ticket. Show B ten
 * days later: the same four grouped again, so A's three who checked in went again.
 */
function seeded() {
  const db = memoryDb();
  seedShow(db, { id: "show-a" });
  seedShow(db, { id: "show-b", startsAt: LATER });
  const members = (["woman", "man", "woman", "non_binary"] as const).map((gender) => seedMember(db, NOW, { gender }));
  for (const m of members) waitingPlan(db, m, "show-a", NOW);
  for (const m of members) waitingPlan(db, m, "show-b", NOW);
  const late = createPlan(db, { memberId: seedMember(db, NOW), eventId: "show-a", groupType: "open", now: NOW });
  if (!late.ok) throw new Error(late.error);
  tick(db, NOW);
  tick(db, new Date(START - 24 * HOUR));
  tick(db, new Date(START - 3 * HOUR));
  const group = (db.query("SELECT id FROM show_group WHERE event_id = 'show-a'").get() as { id: string }).id;
  const [a, b, c] = members as [string, string, string, string];
  db.query("UPDATE group_member SET checked_in_at = ? WHERE group_id = ? AND member_id IN (?, ?, ?)").run(SHOW_START, group, a, b, c);
  const [x, y] = [a, b].sort() as [string, string];
  db.query("INSERT INTO met_edge (group_id, member_a, member_b, created_at) VALUES (?, ?, ?, ?)").run(group, x, y, SHOW_START);
  return db;
}

test("the funnel counts each step per show and in total, with the gender split and the end reasons", () => {
  const db = seeded();
  const result = funnel(db, "2026-11-01T00:00:00Z", "2026-12-01T00:00:00Z");
  const steps = { ticketApproved: 4, grouped: 4 };
  expect(result.shows).toMatchObject([
    { eventId: "show-a", plans: 5, ...steps, live: 4, checkedIn: 3, metPairs: 1, groupsMet: 1, wentAgain: 3 },
    { eventId: "show-b", plans: 4, ...steps, live: 0, checkedIn: 0, metPairs: 0, groupsMet: 0, wentAgain: 0 },
  ]);
  expect(result.total).toEqual({ plans: 9, ticketApproved: 8, grouped: 8, live: 4, checkedIn: 3, metPairs: 1, groupsMet: 1, wentAgain: 3 });
  expect(result.genders).toEqual({ man: 2, non_binary: 2, woman: 4 });
  expect(result.reasons).toEqual({ no_ticket: 1 });
});

test("the range picks shows by their start, and a later show outside it still counts as going again", () => {
  const db = seeded();
  const onlyA = funnel(db, "2026-11-10T00:00:00Z", "2026-11-11T00:00:00Z");
  expect(onlyA.shows.map((s) => [s.eventId, s.wentAgain])).toEqual([["show-a", 3]]);
  expect(funnel(db, "2027-01-01T00:00:00Z", "2027-02-01T00:00:00Z")).toEqual({
    shows: [],
    total: { plans: 0, ticketApproved: 0, grouped: 0, live: 0, checkedIn: 0, metPairs: 0, groupsMet: 0, wentAgain: 0 },
    genders: {},
    reasons: {},
  });
});

test("GET /api/funnel takes IST dates, defaults to the last 90 days, and holds no member id", async () => {
  const db = seeded();
  const ctx = {
    read: db,
    write: db,
    agentRunsDir: "/nonexistent",
    now: () => new Date("2026-11-15T06:00:00Z"),
    startRun: () => ({ runId: "r", logPath: "x" }),
  };
  const get = (query: string) => apiResponse(ctx, new Request(`http://127.0.0.1:3001/api/funnel${query}`));
  const fallback = await get("");
  const body = (await fallback.json()) as { from: string; to: string; total: { plans: number } };
  expect([body.from, body.to, body.total.plans]).toEqual(["2026-08-17", "2026-11-15", 5]);
  const both = (await (await get("?from=2026-11-10&to=2026-11-20")).json()) as { total: { plans: number } };
  expect(both.total.plans).toBe(9);
  const text = JSON.stringify(both);
  for (const { id } of db.query("SELECT id FROM member").all() as { id: string }[]) expect(text).not.toContain(id);
  expect((await get("?from=2026-11-20&to=2026-11-10")).status).toBe(400);
  expect((await get("?from=nope")).status).toBe(400);
});
