import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { savedEventsResponseSchema } from "@turnout/contract/app/activity";
import { NOTICE_PUSH_TEXT, pushPayloadSchema } from "@turnout/contract/app/notices";
import { sameStart } from "@turnout/contract/eventStart";
import { runTickerPass } from "../src/app-api/index.js";
import { sameDoor, samePlace } from "../src/catalog/place.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { queueEventReminders, setBookingAnswer, setEventSaved } from "../src/social/activity.js";
import { eraseMember } from "../src/social/deletion.js";
import { countPlanners, memberEventChanges, queueEventChanges } from "../src/social/eventChanges.js";
import { clearGoingAlone, setGoingAlone } from "../src/social/goingAlone.js";
import { DEFAULT_TUNABLES } from "../src/social/model/tunables.js";
import { callOffEvent, undoCallOff } from "../src/social/operator.js";
import { queueReviewRequests } from "../src/social/reviews.js";
import { setRsvp } from "../src/social/rsvp.js";
import { type TestApp, testApp } from "./appHelpers.js";
import { memberSession } from "./helpers/appFixture.js";
import { seedMember, seedShow } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
/** Sat 12 Dec 2026, 8 PM in Hyderabad. The clock starts two days before. */
const SAT_8PM = "2026-12-12T14:30:00.000Z";
const SUN_7PM = "2026-12-13T13:30:00.000Z";
const START = Date.parse("2026-12-10T06:00:00.000Z");
const day = (date: string) => new Date(`${date}T00:00:00+05:30`).toISOString();

/** A database with one event, a clock, and the ticker's pass run by hand. */
function world() {
  const db = memoryDb();
  let now = START;
  const clock = () => new Date(now);
  seedShow(db, { id: "ev", startsAt: SAT_8PM });
  const me = seedMember(db, clock());
  return {
    db,
    me,
    clock,
    /** The pass runs every 30 s; one a minute is enough here. */
    tick(minutes = 0) {
      let written = queueEventChanges(db, clock());
      for (let at = 0; at < minutes; at++) {
        now += MINUTE;
        written += queueEventChanges(db, clock());
      }
      return written;
    },
    jump(ms: number) {
      now += ms;
    },
    /** What a sync does to the event. */
    set(change: Record<string, string | null>) {
      now += 1000;
      const names = Object.keys(change);
      db.query(`UPDATE event SET ${names.map((n) => `${n} = ?`).join(", ")}, updated_at = ? WHERE id = 'ev'`).run(
        ...Object.values(change),
        clock().toISOString(),
      );
    },
    notices: (memberId = me) =>
      db.query("SELECT kind, detail FROM notice WHERE member_id = ? AND kind LIKE 'event_c%' ORDER BY id").all(memberId) as {
        kind: string;
        detail: string | null;
      }[],
    save: (memberId = me) => {
      now += 1000;
      return setEventSaved(db, memberId, "ev", true, clock());
    },
  };
}

function venue(db: Database, id: string, name: string, point: [number, number] | null, area = "other"): string {
  db.query(
    `INSERT INTO venue (id, city_id, name, name_key, area, geocode_state, lat, lng, created_at, updated_at)
     VALUES (?, '00000000000000000000000hyd', ?, ?, ?, ?, ?, ?, '2026-01-01', '2026-01-01')`,
  ).run(id, name, id, area, point ? "resolved" : "pending", point?.[0] ?? null, point?.[1] ?? null);
  return id;
}

describe("what counts as a change", () => {
  const timed = (startsAt: string) => ({ startsAt, isAllDay: false });
  const only = (date: string) => ({ startsAt: day(date), isAllDay: true });

  test("a start", () => {
    expect(sameStart(timed(SAT_8PM), timed("2026-12-12T14:44:00.000Z"))).toBe(true);
    expect(sameStart(timed(SAT_8PM), timed("2026-12-12T14:45:00.000Z"))).toBe(false);
    expect(sameStart(only("2026-12-12"), timed(SAT_8PM))).toBe(true);
    expect(sameStart(timed(SAT_8PM), only("2026-12-12"))).toBe(true);
    expect(sameStart(only("2026-12-12"), timed(SUN_7PM))).toBe(false);
    expect(sameStart(only("2026-12-12"), only("2026-12-13"))).toBe(false);
  });

  test("a place", () => {
    const at = (id: string, name: string, point: [number, number] | null, area = "other") => ({
      id,
      name,
      area,
      lat: point?.[0] ?? null,
      lng: point?.[1] ?? null,
    });
    const hicc = at("a", "Novotel HICC", [17.4725, 78.3722]);
    // The same building under another name, and the same name far away.
    expect(samePlace(hicc, at("b", "Hall 4", [17.4726, 78.3723]))).toBe(true);
    expect(samePlace(hicc, at("b", "Novotel HICC", [17.24, 78.43]))).toBe(false);
    // No exact point: the name decides, and one name in two areas is two branches.
    expect(samePlace(hicc, at("b", "Novotel Hyderabad Convention Centre", null))).toBe(true);
    expect(samePlace(hicc, at("b", "Lamakaan", null))).toBe(false);
    // A landmark in one hall is no help in another hall of that building.
    expect(sameDoor(hicc, at("b", "Hall 4", [17.4726, 78.3723]))).toBe(false);
    expect(sameDoor(hicc, at("b", "Novotel HICC, Madhapur", null))).toBe(true);
    expect(samePlace(at("a", "Roast Cafe", null, "gachibowli"), at("b", "Roast Cafe", null, "jubilee-hills"))).toBe(false);
  });
});

describe("the ticker's pass", () => {
  test("one notice for a new time, once it has held, and what it was", () => {
    const w = world();
    w.save();
    w.tick();
    w.set({ starts_at: SUN_7PM });
    expect(w.tick(4)).toBe(0);
    expect(w.tick(1)).toBe(1);
    expect(w.tick(60)).toBe(0);
    expect(w.notices()).toEqual([
      { kind: "event_changed", detail: JSON.stringify({ time: { startsAt: SAT_8PM, isAllDay: false }, place: null, backOn: false }) },
    ]);
    expect(memberEventChanges(w.db, w.me, w.clock())).toEqual([
      {
        eventId: "ev",
        time: { was: { startsAt: SAT_8PM, isAllDay: false }, now: { startsAt: SUN_7PM, isAllDay: false } },
        place: null,
        backOn: false,
      },
    ]);
    // Once it has started there is nothing left to say, and once it is over the row is gone.
    w.jump(Date.parse(SUN_7PM) - w.clock().getTime());
    expect(memberEventChanges(w.db, w.me, w.clock())).toEqual([]);
    w.jump(12 * HOUR);
    w.tick();
    expect(w.db.query("SELECT COUNT(*) AS n FROM event_told").get()).toEqual({ n: 0 });
  });

  test("everyone with a plan hears of it once, and nobody else", () => {
    const w = world();
    const [alone, coming, booked, notYet, left, both, gone] = Array.from({ length: 7 }, () => seedMember(w.db, w.clock())) as [
      string,
      string,
      string,
      string,
      string,
      string,
      string,
    ];
    w.db.exec("UPDATE event SET booking_url = 'https://www.instagram.com/some.host/' WHERE id = 'ev'");
    setGoingAlone(w.db, alone, "ev", false, w.clock());
    expect(setRsvp(w.db, coming, "ev", { share: false }, w.clock())).toEqual({ ok: true });
    w.db.exec("DELETE FROM event_save");
    setBookingAnswer(w.db, booked, "ev", true, w.clock());
    setBookingAnswer(w.db, notYet, "ev", false, w.clock());
    setGoingAlone(w.db, left, "ev", false, w.clock());
    clearGoingAlone(w.db, left, "ev");
    w.save(both);
    setGoingAlone(w.db, both, "ev", true, w.clock());
    w.save(gone);
    w.db.query("UPDATE member SET state = 'suspended', state_reason = 'operator' WHERE id = ?").run(gone);
    w.set({ starts_at: SUN_7PM });
    expect(w.tick(6)).toBe(4);
    for (const id of [alone, coming, booked, both]) expect(w.notices(id)).toHaveLength(1);
    for (const id of [notYet, left, gone, w.me]) expect(w.notices(id)).toHaveLength(0);
  });

  test("someone who saves after the change is not told, not even while it settles", () => {
    const w = world();
    w.save();
    w.tick();
    const late = seedMember(w.db, w.clock());
    const later = seedMember(w.db, w.clock());
    w.set({ starts_at: SUN_7PM });
    w.save(late);
    w.tick(2);
    w.save(later);
    w.tick(10);
    expect([w.me, late, later].map((id) => w.notices(id).length)).toEqual([1, 0, 0]);
  });

  test("a save remembers what it saw, so a change before the first pass is told", () => {
    const w = world();
    w.save();
    w.set({ starts_at: SUN_7PM });
    expect(w.tick(6)).toBe(1);
  });

  test("a change and a change back before it was told says nothing", () => {
    const w = world();
    w.save();
    w.tick();
    w.set({ starts_at: SUN_7PM });
    w.set({ starts_at: SAT_8PM });
    expect(w.tick(10)).toBe(0);
    w.set({ starts_at: SUN_7PM });
    w.tick(3);
    w.set({ starts_at: SAT_8PM });
    expect(w.tick(60)).toBe(0);
  });

  test("two changes are two notices, and the page tells them as one", () => {
    const w = world();
    const third = "2026-12-14T13:30:00.000Z";
    w.save();
    w.set({ starts_at: SUN_7PM });
    expect(w.tick(6)).toBe(1);
    w.set({ starts_at: third });
    expect(w.tick(40)).toBe(1);
    expect(w.tick(40)).toBe(0);
    expect(memberEventChanges(w.db, w.me, w.clock())[0]?.time).toEqual({
      was: { startsAt: SAT_8PM, isAllDay: false },
      now: { startsAt: third, isAllDay: false },
    });
  });

  test("a source that flips between two values within 30 minutes is told once", () => {
    const w = world();
    w.save();
    w.set({ starts_at: SUN_7PM });
    expect(w.tick(6)).toBe(1);
    w.set({ starts_at: SAT_8PM });
    expect(w.tick(20)).toBe(0);
    w.set({ starts_at: SUN_7PM });
    expect(w.tick(60)).toBe(0);
    // It went back and stayed there: that is true now, so it is told, and the page has nothing left to say.
    w.set({ starts_at: SAT_8PM });
    expect(w.tick(40)).toBe(1);
    expect(memberEventChanges(w.db, w.me, w.clock())).toEqual([]);
  });

  test("not told: a small move, a time for a day, an end, a price, a source that says less", () => {
    const w = world();
    w.save();
    w.set({ starts_at: "2026-12-12T14:40:00.000Z" });
    w.set({ ends_at: "2026-12-12T20:30:00.000Z" });
    w.db.exec("UPDATE event SET price_min = 4999 WHERE id = 'ev'");
    expect(w.tick(40)).toBe(0);
    // Small moves add up from what was told, not from each other.
    w.set({ starts_at: "2026-12-12T14:50:00.000Z" });
    expect(w.tick(40)).toBe(1);
    w.set({ ends_at: null, starts_at: day("2026-12-12"), time_kind: "date-only" });
    expect(w.tick(40)).toBe(0);
    // It is measured from the time they know, so 11 PM is still a change.
    w.set({ starts_at: "2026-12-12T17:30:00.000Z", time_kind: "timed" });
    expect(w.tick(40)).toBe(1);
  });

  test("a day that gets its time is quiet, and that time counts from then on", () => {
    const w = world();
    w.set({ starts_at: day("2026-12-12"), time_kind: "date-only" });
    w.save();
    w.tick();
    w.set({ starts_at: SAT_8PM, time_kind: "timed" });
    expect(w.tick(40)).toBe(0);
    w.set({ starts_at: "2026-12-12T12:30:00.000Z" });
    expect(w.tick(40)).toBe(1);
  });

  test("a new place is told, and a new row for the same place is not", () => {
    const w = world();
    w.save();
    w.tick();
    w.set({ venue_id: venue(w.db, "same", "Hall ev, first floor", [17.4166, 78.4393]) });
    expect(w.tick(40)).toBe(0);
    w.set({ venue_id: venue(w.db, "far", "Lamakaan", [17.4225, 78.4467]) });
    w.db.exec("UPDATE listing SET src_venue_name = 'Lamakaan'");
    expect(w.tick(40)).toBe(1);
    expect(memberEventChanges(w.db, w.me, w.clock())).toEqual([
      { eventId: "ev", time: null, place: { was: "Hall ev", now: "Lamakaan" }, backOn: false },
    ]);
  });

  test("a move between two branches of one name says which is which, and a move back under another spelling says nothing", () => {
    const w = world();
    const places = () => memberEventChanges(w.db, w.me, w.clock()).map((change) => change.place);
    const at = (id: string, name: string) => {
      w.db.query("UPDATE listing SET src_venue_name = ?").run(name);
      w.set({ venue_id: id });
    };
    venue(w.db, "one", "Roast Cafe", null, "gachibowli");
    venue(w.db, "one-again", "Roast Cafe Hyderabad", null, "gachibowli");
    venue(w.db, "two", "Roast Cafe", null, "jubilee-hills");
    at("one", "Roast Cafe");
    w.save();
    at("two", "Roast Cafe");
    expect(w.tick(6)).toBe(1);
    expect(places()).toEqual([{ was: "Roast Cafe, Gachibowli", now: "Roast Cafe, Jubilee Hills" }]);
    at("one-again", "Roast Cafe Hyderabad");
    expect(w.tick(40)).toBe(1);
    expect(places()).toEqual([]);

    const same = world();
    venue(same.db, "near", "Roast Cafe", [17.44, 78.34], "gachibowli");
    venue(same.db, "far", "Roast Cafe", [17.47, 78.38], "gachibowli");
    same.db.exec("UPDATE listing SET src_venue_name = 'Roast Cafe'");
    same.set({ venue_id: "near" });
    same.save();
    same.set({ venue_id: "far" });
    expect(same.tick(6)).toBe(1);
    expect(memberEventChanges(same.db, same.me, same.clock())[0]?.place).toEqual({ was: "Roast Cafe", now: "another Roast Cafe" });
  });

  test("moved to earlier than now is told while the old start is ahead; a listing that moves on to its next date is not", () => {
    const w = world();
    w.save();
    w.tick();
    w.jump(Date.parse(SAT_8PM) - w.clock().getTime() - 30 * MINUTE);
    w.set({ starts_at: "2026-12-12T12:30:00.000Z" });
    expect(w.tick(6)).toBe(1);

    const weekly = world();
    weekly.save();
    weekly.tick();
    weekly.jump(Date.parse(SAT_8PM) - weekly.clock().getTime() + HOUR);
    weekly.set({ starts_at: "2026-12-19T14:30:00.000Z" });
    expect(weekly.tick(40)).toBe(0);
    // The next date counts from there.
    weekly.set({ starts_at: "2026-12-20T14:30:00.000Z" });
    expect(weekly.tick(40)).toBe(1);
  });

  test("the first run after a deploy tells nobody, and a restart loses nothing", () => {
    const w = world();
    // A save from before the table: no row.
    w.db.query("INSERT INTO event_save (member_id, event_id, created_at) VALUES (?, 'ev', '2026-12-01T00:00:00.000Z')").run(w.me);
    expect(w.tick(40)).toBe(0);
    expect(w.db.query("SELECT event_id, starts_at, sent_at FROM event_told").all()).toEqual([
      { event_id: "ev", starts_at: SAT_8PM, sent_at: null },
    ]);
    w.set({ starts_at: SUN_7PM });
    // Down for a day while it changed.
    w.jump(20 * HOUR);
    expect(w.tick()).toBe(1);
    expect(w.tick()).toBe(0);
  });

  test("an event that leaves the catalogue is not told, and coming back at the same time is not either", () => {
    const w = world();
    w.save();
    w.tick();
    w.set({ state: "delisted" });
    expect(w.tick(40)).toBe(0);
    w.set({ state: "active" });
    expect(w.tick(40)).toBe(0);
  });
});

describe("the reminder and a change", () => {
  const kinds = (w: ReturnType<typeof world>) =>
    (w.db.query("SELECT kind FROM notice WHERE member_id = ? ORDER BY id").all(w.me) as { kind: string }[]).map((n) => n.kind);
  /** The ticker's two passes, every 30 seconds. */
  const run = (w: ReturnType<typeof world>, minutes: number, each: (minute: number) => void = () => {}) => {
    for (let at = 0; at < minutes * 2; at++) {
      w.jump(30_000);
      if (at % 2 === 0) each(at / 2);
      queueEventChanges(w.db, w.clock());
      queueEventReminders(w.db, w.clock());
    }
  };
  const hoursOut = (w: ReturnType<typeof world>, hours: number) => new Date(w.clock().getTime() + hours * HOUR).toISOString();

  test("an event that moves into the next 24 hours sends one notice, the change", () => {
    for (const hours of [20, 1]) {
      const w = world();
      w.save();
      w.set({ starts_at: hoursOut(w, hours) });
      run(w, 50);
      expect(kinds(w)).toEqual(["event_changed"]);
    }
  });

  test("one that moves and stays days away sends the change, and its reminder the day before", () => {
    const w = world();
    w.save();
    w.set({ starts_at: SUN_7PM });
    run(w, 10);
    w.jump(Date.parse(SUN_7PM) - w.clock().getTime() - 23 * HOUR);
    run(w, 10);
    expect(kinds(w)).toEqual(["event_changed", "event_reminder"]);
  });

  test("a small move, which is never told, does not hold the reminder", () => {
    const w = world();
    w.save();
    w.jump(Date.parse(SAT_8PM) - w.clock().getTime() - 24 * HOUR - 5 * MINUTE);
    w.set({ starts_at: "2026-12-12T14:20:00.000Z" });
    run(w, 1);
    expect(kinds(w)).toEqual(["event_reminder"]);
  });

  test("a change taken back before it was told lets the reminder go", () => {
    const w = world();
    w.save();
    w.jump(Date.parse(SAT_8PM) - w.clock().getTime() - 25 * HOUR);
    w.set({ starts_at: hoursOut(w, 20) });
    run(w, 2);
    expect(kinds(w)).toEqual([]);
    w.set({ starts_at: SAT_8PM });
    run(w, 65);
    expect(kinds(w)).toEqual(["event_reminder"]);
  });

  test("an event whose start never settles still gets its reminder before it starts", () => {
    const w = world();
    w.save();
    const [one, two] = [hoursOut(w, 3), hoursOut(w, 4)];
    w.set({ starts_at: one });
    run(w, 170, (minute) => {
      if (minute % 2 === 0) w.set({ starts_at: minute % 4 === 0 ? two : one });
    });
    expect(kinds(w)).toEqual(["event_reminder"]);
  });

  test("a member who plans while the change settles is not told and not reminded twice", () => {
    const w = world();
    w.save();
    w.set({ starts_at: hoursOut(w, 20) });
    const late = seedMember(w.db, w.clock());
    w.save(late);
    run(w, 10);
    expect(w.db.query("SELECT COUNT(*) AS n FROM notice WHERE member_id = ?").get(late)).toEqual({ n: 0 });
  });
});

describe("called off", () => {
  test("tells everyone once, then no reminder and no review request", () => {
    const w = world();
    w.save();
    w.tick();
    w.jump(1000);
    expect(countPlanners(w.db, "ev", w.clock())).toBe(1);
    expect(callOffEvent(w.db, "ev", w.clock())).toEqual({ ok: true, members: 1 });
    expect(w.tick(4)).toBe(0);
    expect(w.tick(1)).toBe(1);
    expect(w.tick(60)).toBe(0);
    expect(w.notices()).toEqual([{ kind: "event_called_off", detail: null }]);
    expect(callOffEvent(w.db, "ev", w.clock())).toEqual({ ok: false, error: "not_allowed" });
    expect(callOffEvent(w.db, "nope", w.clock())).toEqual({ ok: false, error: "not_found" });
    w.jump(Date.parse(SAT_8PM) - w.clock().getTime() - HOUR);
    expect(queueEventReminders(w.db, w.clock())).toBe(0);
    w.jump(24 * HOUR);
    expect(queueReviewRequests(w.db, w.clock(), DEFAULT_TUNABLES)).toBe(0);
    expect(w.db.query("SELECT action, detail FROM operator_action").all()).toEqual([{ action: "event_call_off", detail: '{"members":1}' }]);
  });

  test("on the second day of an event that runs for days", () => {
    const w = world();
    w.set({ ends_at: "2026-12-14T14:30:00.000Z" });
    w.save();
    w.tick();
    w.jump(Date.parse(SUN_7PM) - w.clock().getTime() - 6 * HOUR);
    expect(callOffEvent(w.db, "ev", w.clock())).toEqual({ ok: true, members: 1 });
    expect(w.tick(6)).toBe(1);
  });

  test("undone before it was told: nobody hears a thing. Undone after: they hear that it is on again", () => {
    const w = world();
    w.save();
    w.tick();
    callOffEvent(w.db, "ev", w.clock());
    w.tick(3);
    expect(undoCallOff(w.db, "ev", w.clock())).toEqual({ ok: true });
    expect(w.tick(60)).toBe(0);

    w.jump(1000);
    callOffEvent(w.db, "ev", w.clock());
    expect(w.tick(6)).toBe(1);
    w.jump(1000);
    expect(undoCallOff(w.db, "ev", w.clock())).toEqual({ ok: true });
    expect(undoCallOff(w.db, "ev", w.clock())).toEqual({ ok: false, error: "not_allowed" });
    expect(w.tick(60)).toBe(1);
    expect(w.notices().map((n) => n.kind)).toEqual(["event_called_off", "event_changed"]);
    expect(memberEventChanges(w.db, w.me, w.clock())).toEqual([{ eventId: "ev", time: null, place: null, backOn: true }]);
    // The marks it had are as they were.
    expect(w.db.query("SELECT COUNT(*) AS n FROM event_save").get()).toEqual({ n: 1 });
  });

  test("works for an event its site has dropped already, and undo puts it back to delisted", () => {
    const w = world();
    w.save();
    w.db.exec("UPDATE listing SET state = 'delisted', is_primary = 0; UPDATE event SET state = 'delisted'; DELETE FROM event_told");
    w.jump(1000);
    expect(callOffEvent(w.db, "ev", w.clock())).toEqual({ ok: true, members: 1 });
    expect(w.tick(6)).toBe(1);
    undoCallOff(w.db, "ev", w.clock());
    expect(w.db.query("SELECT state FROM event").get()).toEqual({ state: "delisted" });
    expect(w.tick(60)).toBe(0);
  });

  test("not once the event is over, and an event written again stays called off", () => {
    const w = world();
    callOffEvent(w.db, "ev", w.clock());
    putEvent(w.db, { id: "ev", title: "Again", startsAt: SAT_8PM, venueId: "venue-ev", at: w.clock().toISOString() });
    expect(w.db.query("SELECT state FROM event").get()).toEqual({ state: "cancelled" });
    undoCallOff(w.db, "ev", w.clock());
    w.jump(Date.parse(SAT_8PM) - w.clock().getTime() + 4 * HOUR);
    expect(callOffEvent(w.db, "ev", w.clock())).toEqual({ ok: false, error: "not_allowed" });
  });
});

describe("the routes", () => {
  const saves = async (t: TestApp, token: string) =>
    savedEventsResponseSchema.parse(await (await t.call("GET", "/saves", { token })).json());

  test("a push with fixed words and no event name, then what moved, then nothing after erasure", async () => {
    const t = await testApp();
    const start = new Date(t.clock().getTime() + 72 * HOUR).toISOString();
    const moved = new Date(t.clock().getTime() + 96 * HOUR).toISOString();
    seedShow(t.db, { id: "ev", title: "Secret title", startsAt: start });
    const me = await memberSession(t, 0);
    // A second member with no phone registered for pushes: the notice is kept, and nothing is sent.
    const quiet = await memberSession(t, 1);
    await t.call("POST", "/devices", {
      token: me.token,
      body: { expoPushToken: "ExponentPushToken[aaaaaaaaaaaaaaaaaaaaaa]", platform: "android" },
    });
    for (const who of [me, quiet]) expect((await t.call("PUT", "/events/ev/save", { token: who.token })).status).toBe(204);
    expect((await saves(t, me.token)).changes).toEqual([]);
    t.clock.advance(MINUTE);
    t.db.query("UPDATE event SET starts_at = ?, updated_at = ? WHERE id = 'ev'").run(moved, t.clock().toISOString());
    t.clock.advance(6 * MINUTE);
    await runTickerPass(t.app, "test");
    expect(t.push.sent).toHaveLength(1);
    expect(t.push.sent[0]).toMatchObject({ body: NOTICE_PUSH_TEXT.event_changed.body, channelId: "plans" });
    expect(JSON.stringify(t.push.sent)).not.toContain("Secret title");
    expect(pushPayloadSchema.parse(t.push.sent[0]?.data)).toMatchObject({ kind: "event_changed", eventId: "ev" });
    expect(t.db.query("SELECT push_state FROM notice WHERE member_id = ?").get(quiet.memberId)).toEqual({ push_state: "no_device" });
    expect((await saves(t, quiet.token)).changes?.[0]?.time).toEqual({
      was: { startsAt: start, isAllDay: false },
      now: { startsAt: moved, isAllDay: false },
    });

    eraseMember(t.db, quiet.memberId, { kind: "request" }, t.clock());
    expect(t.db.query("SELECT COUNT(*) AS n FROM notice WHERE member_id = ?").get(quiet.memberId)).toEqual({ n: 0 });
  });

  test("Saved keeps a called-off and a delisted event until its day ends, apart from the ones that are on", async () => {
    const t = await testApp();
    const start = new Date(t.clock().getTime() + 48 * HOUR).toISOString();
    for (const id of ["on", "off", "dropped"]) seedShow(t.db, { id, startsAt: start });
    const me = await memberSession(t, 0);
    for (const id of ["on", "off", "dropped"]) await t.call("PUT", `/events/${id}/save`, { token: me.token });
    callOffEvent(t.db, "off", t.clock());
    t.db.exec(
      "UPDATE listing SET state = 'delisted', is_primary = 0 WHERE event_id = 'dropped'; UPDATE event SET state = 'delisted' WHERE id = 'dropped'",
    );
    const read = async () => {
      const { token } = await t.signIn(me.phone).then((s) => ({ token: s.accessToken }));
      return savedEventsResponseSchema.parse(await (await t.call("GET", "/saves", { token })).json());
    };
    const saved = await read();
    // An older app reads `saves` alone, so it never shows one of the others as on.
    expect(saved.saves.map((s) => s.eventId)).toEqual(["on"]);
    expect(saved.gone?.map((s) => [s.eventId, s.status, s.venueName])).toEqual([
      ["dropped", "delisted", "Hall dropped"],
      ["off", "called_off", "Hall off"],
    ]);
    t.clock.advance(72 * HOUR);
    expect((await read()).gone).toEqual([]);
  });
});
