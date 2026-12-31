import type { Database } from "bun:sqlite";
import { expect, spyOn, test } from "bun:test";
import { reviewRollup } from "../src/catalog/reviews.js";
import { DEFAULT_TUNABLES } from "../src/social/model/tunables.js";
import { passportOf, queueReviewRequests } from "../src/social/reviews.js";
import { siteResponse } from "../src/web/index.js";
import { memoryDb } from "./helpers.js";

/**
 * How SQLite reads the tables that only grow: past events, attendance, reviews and clicks are kept for good, so a query that walks one
 * of them gets slower every week. A plan does not depend on the rows (nothing runs ANALYZE), so an empty database shows it.
 */

const NOW = new Date("2026-09-27T12:00:00.000Z");

/** The plan of every query that `run` makes, each with its lines. */
function plansOf(db: Database, run: () => unknown): { sql: string; plan: string[] }[] {
  const made = new Set<string>();
  const spies = (["prepare", "query"] as const).map((name) => {
    const real = db[name].bind(db);
    return spyOn(db, name).mockImplementation(((sql: string) => {
      made.add(sql);
      return real(sql);
    }) as typeof real);
  });
  run();
  for (const spy of spies) spy.mockRestore();
  return [...made]
    .filter((sql) => /^\s*(SELECT|WITH)/.test(sql))
    .map((sql) => ({ sql, plan: (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map((row) => row.detail) }));
}

const get = (db: Database, path: string) => siteResponse(db, new Request(`http://localhost${path}`), () => NOW);

test.each(["/", "/today", "/c/comedy", "/in/madhapur", "/free", "/map", "/api/map", "/api/events", "/sitemap.xml"])(
  "%s reads no event before its first day",
  (path) => {
    const db = memoryDb();
    const lists = plansOf(db, () => get(db, path)).filter(({ sql }) => /FROM listable_event/.test(sql) && /starts_at </.test(sql));
    expect(lists.length).toBeGreaterThan(0);
    for (const { sql, plan } of lists) {
      const events = plan.filter((line) => /^(SCAN|SEARCH) (e|event_tag)\b/.test(line));
      expect({ sql, first: events[0] }).toEqual({ sql, first: expect.stringContaining("starts_at>? AND starts_at<?") });
    }
  },
);

test("an address that is not there does not read every event", () => {
  const db = memoryDb();
  const plans = plansOf(db, () => expect(get(db, "/e/not-there").status).toBe(404));
  expect(plans.some(({ sql }) => sql.includes("gone_event"))).toBe(true);
  // The index holds only the called-off ones.
  expect(plans.flatMap(({ plan }) => plan).filter((line) => /^SCAN e\b/.test(line))).toEqual(["SCAN e USING INDEX idx_event_cancelled"]);
});

test("a rating starts from the events it is about, not from every review", () => {
  const db = memoryDb();
  for (const scope of ["event", "organiser", "series"] as const) {
    const [rollup] = plansOf(db, () => reviewRollup(db, scope, "x"));
    expect({ scope, reads: rollup?.plan.filter((line) => /^(SCAN|SEARCH) [er]\b/.test(line)) }).toEqual({
      scope,
      reads: [expect.stringMatching(/^SEARCH e /), expect.stringMatching(/^SEARCH r .*\(event_id=\?/)],
    });
  }
});

test("the passport reads the member's rows once, not once for each of them", () => {
  const db = memoryDb();
  const [passport] = plansOf(db, () => passportOf(db, "m"));
  expect(passport?.plan.filter((line) => line.includes("idx_attendance_member"))).toHaveLength(1);
});

test("the review requests take only the plans for events not long over", () => {
  const db = memoryDb();
  const [due] = plansOf(db, () => queueReviewRequests(db, NOW, DEFAULT_TUNABLES));
  // Not event_save: its only index on event_id is partial (reminded_at IS NULL), so it is still scanned (queueReviewRequests).
  for (const table of ["attendance", "outbound_click"])
    expect(due?.plan).toContainEqual(expect.stringMatching(new RegExp(`^SEARCH ${table} .*\\(event_id=\\?`)));
});
