import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import {
  eventReviewsResponseSchema,
  newcomerScore,
  passportResponseSchema,
  reviewWriteResponseSchema,
} from "@turnout/contract/app/reviews";
import { apiResponse } from "../src/admin/server.js";
import { runTickerPass } from "../src/app-api/index.js";
import { attachEvent, createOrganiser, createSeries } from "../src/catalog/organiser.js";
import { reviewRollup, visibleReviews } from "../src/catalog/reviews.js";
import { addMuteRule } from "../src/curation/mute.js";
import type { FetchedItem } from "../src/ingestion/sources/types.js";
import { runSync } from "../src/ingestion/sync.js";
import { recordClick } from "../src/social/activity.js";
import { eraseMember } from "../src/social/deletion.js";
import { eventEndsAt, reviewRequestAt, reviewWindow } from "../src/social/model/review.js";
import { DEFAULT_TUNABLES } from "../src/social/model/tunables.js";
import { queueReviewRequests } from "../src/social/reviews.js";
import { eventsApiList } from "../src/web/api.js";
import { detailPage, organiserPage } from "../src/web/pages.js";
import { testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { seedShow } from "./helpers/socialFixture.js";

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
const GOOD = { rating: 5, newcomerFriendly: "yes", wasWelcomed: true, wouldReturn: true, body: "The host sat me at a table." };

// The test clock reads 2026-10-27T06:00Z (11:30 IST). "Past" started 18:30 IST yesterday and ended three hours later.
async function world() {
  const t = await testApp();
  seedShow(t.db, { id: "ev-past", title: "Board games", startsAt: "2026-10-26T13:00:00.000Z" });
  seedShow(t.db, { id: "ev-later", title: "Run club", startsAt: "2026-10-28T13:00:00.000Z" });
  const me = await memberSession(t, 0, { name: "Asha" });
  const other = await memberSession(t, 1, { name: "Ravi" });
  const as = (s: { token: string }) => ({
    passport: async () => passportResponseSchema.parse(await (await t.call("GET", "/me/passport", { token: s.token })).json()).stamps,
    remove: (eventId: string) => t.call("DELETE", `/events/${eventId}/attendance`, { token: s.token }),
    attend: (eventId: string) => t.call("PUT", `/events/${eventId}/attendance`, { token: s.token }),
    review: (eventId: string, body: unknown = GOOD) => t.call("PUT", `/events/${eventId}/review`, { token: s.token, body }),
    list: async (eventId: string) =>
      eventReviewsResponseSchema.parse(await (await t.call("GET", `/events/${eventId}/reviews`, { token: s.token })).json()),
  });
  return { t, me, other, mine: as(me), theirs: as(other) };
}

function admin(db: Database, now: Date) {
  return (method: string, path: string, body?: unknown) =>
    apiResponse(
      { read: db, write: db, agentRunsDir: "/nonexistent", token: "t", now: () => now, startRun: () => ({ runId: "r", logPath: "x" }) },
      new Request(`http://127.0.0.1:3001${path}`, {
        method,
        headers: { authorization: "Bearer t", ...(body === undefined ? {} : { "content-type": "application/json" }) },
        body: body === undefined ? undefined : JSON.stringify(body),
      }),
    );
}

describe("attendance", () => {
  test("I went works once the event started, repeats are fine, and an unknown event is a 404", async () => {
    const { t, mine } = await world();
    expect((await mine.attend("ev-past")).status).toBe(204);
    expect((await mine.attend("ev-past")).status).toBe(204);
    expect(t.db.query("SELECT method FROM attendance").all()).toEqual([{ method: "self_report" }]);
    expect((await mine.attend("ev-later")).status).toBe(409);
    expect((await mine.attend("nope")).status).toBe(404);
  });
});

test("I went has a daily limit for each member, and the next day starts fresh", async () => {
  const { t, me, mine, theirs } = await world();
  const { limit } = t.app.config.tunables.rate.attendPerMemberDay;
  for (let i = 0; i < limit; i++) expect((await mine.attend("ev-past")).status).toBe(204);
  const refused = await mine.attend("ev-past");
  expect([refused.status, ((await refused.json()) as { error: { code: string } }).error.code]).toEqual([429, "rate_limited"]);
  expect((await theirs.attend("ev-past")).status).toBe(204);
  t.clock.advance(DAY);
  const { accessToken } = await t.signIn(me.phone);
  expect((await t.call("PUT", "/events/ev-past/attendance", { token: accessToken })).status).toBe(204);
});

describe("writing a review", () => {
  test("needs attendance", async () => {
    const { mine } = await world();
    const response = await mine.review("ev-past");
    expect(response.status).toBe(403);
    expect(((await response.json()) as { error: { code: string } }).error.code).toBe("forbidden");
  });

  test("needs the event over and the window open", async () => {
    const { t, me, mine } = await world();
    t.clock.set("2026-10-26T14:00:00.000Z"); // an hour in
    expect((await mine.attend("ev-past")).status).toBe(204);
    expect((await mine.review("ev-past")).status).toBe(409);
    t.clock.set(new Date(Date.parse("2026-10-26T16:00:00.000Z") + DEFAULT_TUNABLES.review.windowDays * DAY));
    // The access token from two weeks ago has run out: sign in again.
    const { accessToken } = await t.signIn(me.phone);
    const closed = await t.call("PUT", "/events/ev-past/review", { token: accessToken, body: GOOD });
    expect(closed.status).toBe(409);
    expect(((await closed.json()) as { error: { code: string } }).error.code).toBe("outside_window");
  });

  test("one review per member per event: a second write edits it", async () => {
    const { t, mine } = await world();
    await mine.attend("ev-past");
    const first = reviewWriteResponseSchema.parse(await (await mine.review("ev-past")).json());
    expect(first.review).toMatchObject({ rating: 5, state: "visible", body: GOOD.body });
    const second = reviewWriteResponseSchema.parse(await (await mine.review("ev-past", { ...GOOD, rating: 3, body: "  " })).json());
    expect(second.review).toMatchObject({ id: first.review.id, rating: 3, body: null });
    expect(t.db.query("SELECT COUNT(*) AS n FROM review").get()).toEqual({ n: 1 });
  });

  test("refuses an unknown field and a body over 500 characters", async () => {
    const { mine } = await world();
    await mine.attend("ev-past");
    expect((await mine.review("ev-past", { ...GOOD, photo: "x" })).status).toBe(400);
    expect((await mine.review("ev-past", { ...GOOD, body: "x".repeat(501) })).status).toBe(400);
    expect((await mine.review("ev-past", { ...GOOD, rating: 6 })).status).toBe(400);
  });

  test("the database refuses a review whose attendance is another member's", async () => {
    const { t, me, other, theirs } = await world();
    await theirs.attend("ev-past");
    const attendanceId = (t.db.query("SELECT id FROM attendance WHERE member_id = ?").get(other.memberId) as { id: string }).id;
    const at = t.clock().toISOString();
    expect(() =>
      t.db
        .query(
          `INSERT INTO review (id, event_id, member_id, attendance_id, rating, newcomer_friendly, was_welcomed, would_return, created_at, updated_at)
           VALUES ('r1', 'ev-past', ?, ?, 4, 'yes', 1, 1, ?, ?)`,
        )
        .run(me.memberId, attendanceId, at, at),
    ).toThrow(/FOREIGN KEY/);
  });
});

describe("the review window", () => {
  test("the reviews answer says where the event is in the review rules", async () => {
    const { t } = await world();
    const windowAt = async (eventId: string) =>
      eventReviewsResponseSchema.parse(await (await t.call("GET", `/events/${eventId}/reviews`)).json()).reviewWindow;
    expect(await windowAt("ev-later")).toBe("not_started");
    expect(await windowAt("ev-past")).toBe("open");
    t.clock.set("2026-10-26T14:00:00.000Z"); // an hour into ev-past
    expect(await windowAt("ev-past")).toBe("not_ended");
    t.clock.set(new Date(Date.parse("2026-10-26T16:00:00.000Z") + DEFAULT_TUNABLES.review.windowDays * DAY));
    expect(await windowAt("ev-past")).toBe("closed");
  });
});

describe("reading reviews", () => {
  test("lists visible reviews with the first name only, and the rollup", async () => {
    const { t, mine, theirs } = await world();
    await mine.attend("ev-past");
    await theirs.attend("ev-past");
    await mine.review("ev-past");
    await theirs.review("ev-past", { ...GOOD, rating: 4, newcomerFriendly: "somewhat", body: null });
    const body = await mine.list("ev-past");
    expect(body.rollup).toEqual({ count: 2, averageRating: 4.5, newcomerFriendly: { yes: 1, somewhat: 1, no: 0 }, welcomed: 2 });
    expect(body.reviews.map((r) => r.firstName).sort()).toEqual(["Asha", "Ravi"]);
    expect(JSON.stringify(body.reviews)).not.toMatch(/\+1202|photos\//);
    expect(body.attended).toBe(true);
    expect(body.mine?.rating).toBe(5);
    expect((await t.call("GET", "/events/nope/reviews", { token: "x" })).status).toBe(401);
  });

  test("anyone can read them; only a signed-in caller gets their own review and attendance", async () => {
    const { t, mine } = await world();
    await mine.attend("ev-past");
    await mine.review("ev-past");
    const anonymous = eventReviewsResponseSchema.parse(await (await t.call("GET", "/events/ev-past/reviews")).json());
    expect(anonymous.rollup.count).toBe(1);
    expect(anonymous.reviews[0]?.firstName).toBe("Asha");
    expect("mine" in anonymous || "attended" in anonymous).toBe(false);
    expect((await t.call("GET", "/events/nope/reviews")).status).toBe(404);
    expect((await t.call("GET", "/events/ev-past/reviews?limit=1")).status).toBe(400);
  });

  test("a host's and a series' rollups cover all their events and show on the host page and the event page", async () => {
    const { t, mine, theirs } = await world();
    const at = t.clock().toISOString();
    const organiserId = createOrganiser(t.db, "board-club", { name: "Board Club" }, at) as string;
    const seriesId = createSeries(
      t.db,
      { organiserId, title: "Game night", ruleText: "Every Monday, 6:30 pm", defaultVenueId: null },
      at,
    ) as string;
    seedShow(t.db, { id: "ev-earlier", title: "Board games", startsAt: "2026-10-19T13:00:00.000Z" });
    expect(attachEvent(t.db, "ev-past", { organiserId, seriesId, newcomerNote: null }, at)).toEqual({ ok: true });
    expect(attachEvent(t.db, "ev-earlier", { organiserId, seriesId: null, newcomerNote: null }, at)).toEqual({ ok: true });
    await mine.attend("ev-past");
    await mine.review("ev-past");
    await theirs.attend("ev-earlier");
    await theirs.review("ev-earlier", { ...GOOD, rating: 3, newcomerFriendly: "no" });
    expect(reviewRollup(t.db, "organiser", organiserId)).toEqual({
      count: 2,
      averageRating: 4,
      newcomerFriendly: { yes: 1, somewhat: 0, no: 1 },
      welcomed: 2,
    });
    expect(reviewRollup(t.db, "series", seriesId).count).toBe(1);
    const page = await organiserPage(t.db, new URL("http://x/o/board-club"), t.clock, "board-club").text();
    expect(page).toContain("4.0 out of 5 from 2 members who went. 50% said it was newcomer-friendly.");
    const detail = await detailPage(t.db, "ev-past", "http://x", t.clock).text();
    expect(detail).toContain("4.0 out of 5 from 2 members, 50% newcomer-friendly");
    expect(detail).toContain("5.0 out of 5 from 1 member, 100% newcomer-friendly");
  });

  test("newcomer_friendly=1 lists only events whose host meets the newcomer bar, the same bar as newcomerScore", async () => {
    const { t, mine, theirs } = await world();
    const at = t.clock().toISOString();
    const organiserId = createOrganiser(t.db, "board-club", { name: "Board Club" }, at) as string;
    for (const id of ["ev-past", "ev-later"]) {
      expect(attachEvent(t.db, id, { organiserId, seriesId: null, newcomerNote: null }, at)).toEqual({ ok: true });
    }
    const welcoming = async () => {
      const response = eventsApiList(t.db, new URL("http://x/api/events?newcomer_friendly=1"), t.clock);
      const ids = ((await response.json()) as { events: { id: string }[] }).events.map((event) => event.id);
      expect(ids.includes("ev-later")).toBe(newcomerScore(reviewRollup(t.db, "organiser", organiserId)) !== null);
      return ids;
    };
    const reviewer = async (index: number) => {
      const s = await memberSession(t, index, { name: `Member ${index}` });
      return (body: unknown) =>
        t
          .call("PUT", "/events/ev-past/attendance", { token: s.token })
          .then(() => t.call("PUT", "/events/ev-past/review", { token: s.token, body }));
    };
    await mine.attend("ev-past");
    await mine.review("ev-past");
    await theirs.attend("ev-past");
    await theirs.review("ev-past");
    // Two reviews: too few, however warm.
    expect(await welcoming()).toEqual([]);
    // Two of three felt welcome (67%): below the bar.
    await (await reviewer(2))({ ...GOOD, wasWelcomed: false });
    expect(await welcoming()).toEqual([]);
    // Three of four (75%): meets it. The event that already happened is not listed, the upcoming one is.
    await (await reviewer(3))(GOOD);
    expect(await welcoming()).toEqual(["ev-later"]);
    expect(() => eventsApiList(t.db, new URL("http://x/api/events?newcomer_friendly=yes"), t.clock)).toThrow("invalid newcomer_friendly");
  });

  test("one member who reviews every evening of a host counts once for the host and the series, with the newest review", async () => {
    const { t, mine, theirs } = await world();
    const at = t.clock().toISOString();
    const organiserId = createOrganiser(t.db, "board-club", { name: "Board Club" }, at) as string;
    const seriesId = createSeries(
      t.db,
      { organiserId, title: "Game night", ruleText: "Every Monday, 6:30 pm", defaultVenueId: null },
      at,
    ) as string;
    const evenings = ["ev-past", "ev-earlier", "ev-first"];
    seedShow(t.db, { id: "ev-earlier", startsAt: "2026-10-19T13:00:00.000Z" });
    seedShow(t.db, { id: "ev-first", startsAt: "2026-10-15T13:00:00.000Z" });
    for (const id of [...evenings, "ev-later"]) attachEvent(t.db, id, { organiserId, seriesId, newcomerNote: null }, at);
    for (const [index, id] of evenings.entries()) {
      await mine.attend(id);
      t.clock.advance(1000);
      expect((await mine.review(id, { ...GOOD, rating: 5 - index })).status).toBe(200);
    }
    for (const [scope, id] of [
      ["organiser", organiserId],
      ["series", seriesId],
    ] as const)
      expect(reviewRollup(t.db, scope, id)).toEqual({
        count: 1,
        averageRating: 3,
        newcomerFriendly: { yes: 1, somewhat: 0, no: 0 },
        welcomed: 1,
      });
    expect(reviewRollup(t.db, "event", "ev-past")).toMatchObject({ count: 1, averageRating: 5 });
    const welcoming = async () => {
      const response = eventsApiList(t.db, new URL("http://x/api/events?newcomer_friendly=1"), t.clock);
      return ((await response.json()) as { events: { id: string }[] }).events.map((event) => event.id);
    };
    expect(await welcoming()).toEqual([]);
    // Two more people make three, which is the bar.
    await theirs.attend("ev-past");
    await theirs.review("ev-past");
    expect(await welcoming()).toEqual([]);
    const third = await memberSession(t, 2, { name: "Meera" });
    await t.call("PUT", "/events/ev-past/attendance", { token: third.token });
    await t.call("PUT", "/events/ev-past/review", { token: third.token, body: GOOD });
    expect(await welcoming()).toEqual(["ev-later"]);
  });

  test("hidden and removed reviews are left out of lists, rollups and the event page", async () => {
    const { t, mine, theirs } = await world();
    await mine.attend("ev-past");
    await theirs.attend("ev-past");
    await mine.review("ev-past");
    await theirs.review("ev-past", { ...GOOD, rating: 1, newcomerFriendly: "no", body: "Hidden words" });
    const theirId = (t.db.query("SELECT id FROM review WHERE rating = 1").get() as { id: string }).id;
    // A removed review cannot be edited by its author; a hidden one can.
    const call = admin(t.db, t.clock());
    expect((await call("POST", `/api/reviews/${theirId}/hide`)).status).toBe(200);
    expect(reviewRollup(t.db, "event", "ev-past")).toEqual({
      count: 1,
      averageRating: 5,
      newcomerFriendly: { yes: 1, somewhat: 0, no: 0 },
      welcomed: 1,
    });
    expect(visibleReviews(t.db, "ev-past", undefined).reviews).toHaveLength(1);
    const html = await detailPage(t.db, "ev-past", "http://x", t.clock).text();
    expect(html).toContain("5.0 out of 5 from 1 member who went. 100% said it was newcomer-friendly.");
    expect(html).toContain("Asha");
    expect(html).not.toContain("Hidden words");
    // The author still sees their own review and its state.
    expect((await theirs.list("ev-past")).mine?.state).toBe("hidden");
    expect((await theirs.review("ev-past", { ...GOOD, rating: 2, body: "Hidden words" })).status).toBe(200);
    expect((await call("POST", `/api/reviews/${theirId}/remove`)).status).toBe(200);
    expect(reviewRollup(t.db, "event", "ev-past").count).toBe(1);
    const refused = await theirs.review("ev-past");
    expect(refused.status).toBe(403);
    expect(((await refused.json()) as { error: { code: string } }).error.code).toBe("forbidden");
    expect(t.db.query("SELECT rating FROM review WHERE id = ?").get(theirId)).toEqual({ rating: 2 });
  });
});

describe("the passport", () => {
  test("has only the member's own evenings, newest start first, and keeps one whose source was switched off", async () => {
    const { t, mine, theirs } = await world();
    seedShow(t.db, { id: "ev-old", title: "Quiz", startsAt: "2026-10-20T13:00:00.000Z", source: "luma" });
    seedShow(t.db, { id: "ev-theirs", startsAt: "2026-10-25T13:00:00.000Z" });
    const at = t.clock().toISOString();
    const organiserId = createOrganiser(t.db, "lamp-club", { name: "Lamp Club" }, at);
    attachEvent(t.db, "ev-past", { organiserId, seriesId: null, newcomerNote: null }, at);
    for (const id of ["ev-old", "ev-past"]) await mine.attend(id);
    await theirs.attend("ev-theirs");
    t.db.exec("UPDATE source SET is_enabled = 0 WHERE key = 'luma'");
    const stamps = await mine.passport();
    expect(stamps.map((s) => [s.eventId, s.openId, s.hostName])).toEqual([
      ["ev-past", "ev-past", "Lamp Club"],
      ["ev-old", null, null],
    ]);
    expect(stamps[0]).toMatchObject({ title: "Board games", category: "comedy", startsAt: "2026-10-26T13:00:00.000Z", timeKind: "timed" });
  });

  test("a merged event opens the one it was merged into, and is removed by its own id", async () => {
    const { t, mine } = await world();
    seedShow(t.db, { id: "ev-into", startsAt: "2026-10-26T13:00:00.000Z" });
    await mine.attend("ev-past");
    t.db.exec("UPDATE event SET state = 'delisted', merged_into = 'ev-into' WHERE id = 'ev-past'");
    expect((await mine.passport()).map((s) => [s.eventId, s.openId])).toEqual([["ev-past", "ev-into"]]);
    expect((await mine.remove("ev-past")).status).toBe(204);
    expect(await mine.passport()).toEqual([]);
  });

  test("events merged into one are one stamp, and removing it forgets every row behind it", async () => {
    const { t, mine, theirs } = await world();
    const merge = (id: string) => t.db.query("UPDATE event SET state = 'delisted', merged_into = 'ev-into' WHERE id = ?").run(id);
    for (const id of ["ev-into", "ev-third"]) seedShow(t.db, { id, startsAt: "2026-10-26T13:00:00.000Z" });
    for (const id of ["ev-past", "ev-third"]) {
      await mine.attend(id);
      await theirs.attend(id);
    }
    await mine.review("ev-past");
    for (const id of ["ev-past", "ev-third"]) merge(id);
    expect((await mine.passport()).map((s) => [s.eventId, s.openId])).toEqual([["ev-past", "ev-into"]]);
    await mine.attend("ev-into");
    expect((await mine.passport()).map((s) => s.eventId)).toEqual(["ev-into"]);

    t.db.exec("UPDATE review SET state = 'removed'");
    expect((await mine.remove("ev-into")).status).toBe(403);
    expect(await mine.passport()).toHaveLength(1);
    t.db.exec("UPDATE review SET state = 'visible'");
    expect((await mine.remove("ev-into")).status).toBe(204);
    expect(await mine.passport()).toEqual([]);
    expect(t.db.query("SELECT COUNT(*) AS n FROM attendance").get()).toEqual({ n: 2 });
    expect(await theirs.passport()).toHaveLength(1);
  });

  test("removing takes a visible review with it, twice is fine, and the member can say they went again", async () => {
    const { t, mine, theirs } = await world();
    for (const who of [mine, theirs]) await who.attend("ev-past");
    await mine.review("ev-past", { ...GOOD, rating: 1 });
    await theirs.review("ev-past");
    expect(reviewRollup(t.db, "event", "ev-past")).toMatchObject({ count: 2, averageRating: 3 });
    expect((await mine.remove("ev-past")).status).toBe(204);
    expect((await mine.remove("ev-past")).status).toBe(204);
    expect((await mine.remove("no-such-event")).status).toBe(204);
    expect(reviewRollup(t.db, "event", "ev-past")).toMatchObject({ count: 1, averageRating: 5 });
    expect((await mine.attend("ev-past")).status).toBe(204);
    expect(await mine.passport()).toHaveLength(1);
    expect((await mine.list("ev-past")).mine).toBeNull();
  });

  test.each(["hidden", "removed"])("a %s review keeps its evening, so it cannot be posted again", async (state) => {
    const { t, mine } = await world();
    await mine.attend("ev-past");
    await mine.review("ev-past");
    t.db.query("UPDATE review SET state = ?").run(state);
    const refused = await mine.remove("ev-past");
    expect([refused.status, ((await refused.json()) as { error: { code: string } }).error.code]).toEqual([403, "forbidden"]);
    expect(await mine.passport()).toHaveLength(1);
    expect(t.db.query("SELECT state FROM review").all()).toEqual([{ state }]);
  });
});

describe("erasure", () => {
  test("deletes the member's attendance and reviews", async () => {
    const { t, me, mine } = await world();
    await mine.attend("ev-past");
    await mine.review("ev-past");
    eraseMember(t.db, me.memberId, { kind: "self" }, t.clock());
    expect(t.db.query("SELECT (SELECT COUNT(*) FROM attendance) + (SELECT COUNT(*) FROM review) AS n").get()).toEqual({ n: 0 });
  });
});

describe("the review request", () => {
  test("goes once per member per event the morning after, however often the pass runs", async () => {
    const { t, me, mine, theirs } = await world();
    await mine.attend("ev-past");
    await theirs.attend("ev-past");
    await theirs.review("ev-past");
    t.clock.set("2026-10-27T04:29:00.000Z"); // 09:59 IST: not yet
    expect(queueReviewRequests(t.db, t.clock(), t.app.config.tunables)).toBe(0);
    t.clock.set("2026-10-27T04:30:00.000Z");
    await runTickerPass(t.app, "holder");
    await runTickerPass(t.app, "holder");
    expect(queueReviewRequests(t.db, t.clock(), t.app.config.tunables)).toBe(0);
    // The member who already reviewed gets none.
    expect(t.db.query("SELECT member_id AS memberId, kind, event_id AS eventId FROM notice WHERE kind = 'review_request'").all()).toEqual([
      { memberId: me.memberId, kind: "review_request", eventId: "ev-past" },
    ]);
  });

  test("also goes to a member who saved the event, but not twice to one who saved it and went", async () => {
    const { t, me, other, mine } = await world();
    await mine.attend("ev-past");
    const at = t.clock().toISOString();
    for (const memberId of [me.memberId, other.memberId]) {
      t.db.query("INSERT INTO event_save (member_id, event_id, created_at, reminded_at) VALUES (?, 'ev-past', ?, ?)").run(memberId, at, at);
    }
    expect(queueReviewRequests(t.db, t.clock(), t.app.config.tunables)).toBe(2);
    expect(queueReviewRequests(t.db, t.clock(), t.app.config.tunables)).toBe(0);
  });

  test("also goes to a member who tapped to book, but not twice to one who tapped twice, saved it and went", async () => {
    const { t, me, other, mine } = await world();
    await mine.attend("ev-past");
    const at = t.clock();
    // Before the end: a tap once the event is over is not recorded (test/pastEvents.test.ts).
    const tapped = new Date("2026-10-26T12:00:00.000Z");
    t.db
      .query("INSERT INTO event_save (member_id, event_id, created_at, reminded_at) VALUES (?1, 'ev-past', ?2, ?2)")
      .run(me.memberId, at.toISOString());
    for (const memberId of [me.memberId, me.memberId, other.memberId, null]) {
      recordClick(t.db, { eventId: "ev-past", channel: memberId ? "app" : "web", memberId, anonId: null, refCode: null, now: tapped });
    }
    expect(queueReviewRequests(t.db, at, t.app.config.tunables)).toBe(2);
    expect(queueReviewRequests(t.db, at, t.app.config.tunables)).toBe(0);
    expect(t.db.query("SELECT member_id AS id FROM notice WHERE kind = 'review_request' ORDER BY id").all()).toEqual(
      [me.memberId, other.memberId].sort().map((id) => ({ id })),
    );
  });

  test("goes out, and the review is taken, when the source drops the event once it is over; a delisted or muted event asks nobody", async () => {
    const t = await testApp();
    const me = await memberSession(t, 0, { name: "Asha" });
    const starts = {
      "board-games": "2026-10-27T13:00:00.000Z",
      "called-off": "2026-10-27T14:00:00.000Z",
      muted: "2026-10-27T15:00:00.000Z",
      later: "2026-11-20T13:00:00.000Z",
      "much-later": "2026-11-21T13:00:00.000Z",
      last: "2026-11-22T13:00:00.000Z",
    };
    /** One healthy sync: the source still lists these. */
    const sync = async (at: string, ...listed: (keyof typeof starts)[]) => {
      t.clock.set(at);
      const items = listed.map((id): FetchedItem => {
        const seen = { slug: id, title: id, venueName: `Hall ${id}`, sourceUrl: `https://example.test/${id}` };
        const nothing = { description: null, endsAt: null, address: null, latitude: null, longitude: null, priceMin: null };
        const occurrence = { ...seen, ...nothing, sourceEventId: id, sourceSlotId: "0", startsAt: starts[id] };
        return { id, raw: { id }, occurrences: [{ ...occurrence, timeKind: "timed", categories: [], tags: [], isFree: true }] };
      });
      expect(await runSync({ db: t.db, now: t.clock, fetchedBySource: { luma: items } })).toMatchObject({ unhealthySources: {} });
    };
    const rest = ["later", "much-later", "last"] as const;
    await sync("2026-10-27T06:00:00.000Z", "board-games", "called-off", "muted", ...rest);
    const idOf = (title: string) => (t.db.query("SELECT id FROM event WHERE title = ?").get(title) as { id: string }).id;
    const [over, calledOff, muted] = ["board-games", "called-off", "muted"].map(idOf) as [string, string, string];
    for (const id of [over, calledOff, muted]) expect((await t.call("PUT", `/events/${id}/save`, { token: me.token })).status).toBe(204);
    // Dropped by two syncs before it starts, so it is off.
    await sync("2026-10-27T08:00:00.000Z", "board-games", "muted", ...rest);
    await sync("2026-10-27T10:00:00.000Z", "board-games", "muted", ...rest);
    // These two are dropped once they are over.
    await sync("2026-10-27T18:00:00.000Z", ...rest);
    await sync("2026-10-28T00:00:00.000Z", ...rest);
    addMuteRule(t.db, "title", "muted");

    t.clock.set("2026-10-28T04:30:00.000Z"); // 10:00 IST the next morning
    await runTickerPass(t.app, "holder");
    await runTickerPass(t.app, "holder");
    expect(t.db.query("SELECT event_id AS id FROM notice WHERE kind = 'review_request'").all()).toEqual([{ id: over }]);
    const { accessToken: token } = await t.signIn(me.phone);
    const reviews = (id: string) => t.call("GET", `/events/${id}/reviews`, { token });
    expect(eventReviewsResponseSchema.parse(await (await reviews(over)).json()).reviewWindow).toBe("open");
    expect((await t.call("PUT", `/events/${over}/attendance`, { token })).status).toBe(204);
    expect((await t.call("PUT", `/events/${over}/review`, { token, body: GOOD })).status).toBe(200);
    for (const id of [calledOff, muted]) expect((await reviews(id)).status).toBe(404);
  });

  test("is not sent after the review window closes", async () => {
    const { t, mine } = await world();
    await mine.attend("ev-past");
    t.clock.set(new Date(Date.parse("2026-10-26T16:00:00.000Z") + DEFAULT_TUNABLES.review.windowDays * DAY));
    expect(queueReviewRequests(t.db, t.clock(), t.app.config.tunables)).toBe(0);
  });
});

describe("moderation and host replies", () => {
  test("each state change writes an operator_action; a repeat writes nothing", async () => {
    const { t, mine } = await world();
    await mine.attend("ev-past");
    const { review } = reviewWriteResponseSchema.parse(await (await mine.review("ev-past")).json());
    const call = admin(t.db, t.clock());
    await call("POST", `/api/reviews/${review.id}/hide`);
    await call("POST", `/api/reviews/${review.id}/hide`);
    await call("POST", `/api/reviews/${review.id}/restore`);
    expect(t.db.query("SELECT action, subject_kind AS type, subject_id AS id, detail FROM operator_action ORDER BY id").all()).toEqual([
      { action: "review_hidden", type: "review", id: review.id, detail: '{"from":"visible"}' },
      { action: "review_visible", type: "review", id: review.id, detail: '{"from":"hidden"}' },
    ]);
    expect((await call("POST", "/api/reviews/nope/hide")).status).toBe(404);
    expect((await call("POST", `/api/reviews/${review.id}/delete`)).status).toBe(404);
    const listed = (await (await call("GET", "/api/reviews?state=visible")).json()) as { reviews: { id: string }[] };
    expect(listed.reviews.map((r) => r.id)).toEqual([review.id]);
  });

  test("the host replies once and the reviewer gets a host_reply notice", async () => {
    const { t, me, mine } = await world();
    await mine.attend("ev-past");
    const { review } = reviewWriteResponseSchema.parse(await (await mine.review("ev-past")).json());
    const call = admin(t.db, t.clock());
    expect((await call("POST", `/api/reviews/${review.id}/reply`, { reply: "Thanks for coming!" })).status).toBe(200);
    expect((await call("POST", `/api/reviews/${review.id}/reply`, { reply: "Again" })).status).toBe(409);
    expect((await mine.list("ev-past")).reviews[0]?.hostReply).toBe("Thanks for coming!");
    expect(t.db.query("SELECT member_id AS memberId, event_id AS eventId FROM notice WHERE kind = 'host_reply'").all()).toEqual([
      { memberId: me.memberId, eventId: "ev-past" },
    ]);
    expect(t.db.query("SELECT action FROM operator_action").all()).toEqual([{ action: "review_host_reply" }]);
  });
});

describe("the review time rules", () => {
  const t = DEFAULT_TUNABLES;
  test("a date-only event ends at the end of its IST day and is asked about the next morning", () => {
    const day = { startsAt: "2026-10-25T18:30:00.000Z", endsAt: null, timeKind: "date-only" as const };
    expect(eventEndsAt(day, t).toISOString()).toBe("2026-10-26T18:30:00.000Z");
    expect(reviewRequestAt(day, t).toISOString()).toBe("2026-10-27T04:30:00.000Z");
  });

  test("an end before the start counts as no end, however far back it is", async () => {
    const wrong = { startsAt: "2026-10-26T13:00:00.000Z", endsAt: "2026-09-26T16:00:00.000Z", timeKind: "timed" as const };
    expect(eventEndsAt(wrong, t).toISOString()).toBe("2026-10-26T16:00:00.000Z");
    const { t: app, mine } = await world();
    app.db.query("UPDATE event SET ends_at = ? WHERE id = 'ev-past'").run(wrong.endsAt);
    await mine.attend("ev-past");
    expect(queueReviewRequests(app.db, app.clock(), t)).toBe(1);
  });

  test("an event ending after midnight IST is asked about the morning after its last day", () => {
    const late = { startsAt: "2026-10-26T16:00:00.000Z", endsAt: "2026-10-26T19:00:00.000Z", timeKind: "timed" as const };
    expect(reviewRequestAt(late, t).toISOString()).toBe("2026-10-28T04:30:00.000Z");
    expect(reviewWindow(late, new Date("2026-10-26T18:00:00.000Z"), t)).toBe("not_ended");
    expect(reviewWindow(late, new Date("2026-10-26T19:00:00.000Z"), t)).toBe("open");
  });
});
