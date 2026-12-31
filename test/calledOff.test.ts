import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { eventDetailSchema } from "@turnout/contract/events";
import { getEvent } from "../src/admin/api.js";
import { hiddenReasons } from "../src/admin/reasons.js";
import { apiResponse } from "../src/admin/server.js";
import { attachEvent, createSeries } from "../src/catalog/organiser.js";
import { addMuteRule } from "../src/curation/mute.js";
import { runSync } from "../src/ingestion/sync.js";
import { listGoneSaves, listSavedEvents, setEventSaved } from "../src/social/activity.js";
import { reelList } from "../src/social/adminReads.js";
import { memberEventChanges, queueEventChanges } from "../src/social/eventChanges.js";
import { setGoingAlone } from "../src/social/goingAlone.js";
import { publishReel } from "../src/social/operator.js";
import { addReel, listReels, setReelSaved } from "../src/social/reels.js";
import { recordMemberStats } from "../src/social/stats.js";
import { hostNumbers } from "../src/social/statsReads.js";
import { istCalendarDate } from "../src/utils/time.js";
import { siteResponse } from "../src/web/index.js";
import { item } from "./adminHelpers.js";
import { seedMember } from "./helpers/socialFixture.js";
import { memoryDb } from "./helpers.js";

const NOW = new Date("2026-09-08T12:00:00.000Z");
const later = (hours: number) => new Date(NOW.getTime() + hours * 3_600_000);
const SHOW = { title: "Standup Night", venueName: "Phoenix Arena" };

const idOf = (db: Database, source: string) =>
  (db.query("SELECT event_id AS id FROM listing WHERE src_event_id = ?").get(source) as { id: string }).id;
const states = (db: Database) => db.query("SELECT state FROM event ORDER BY id").all();
const sync = (db: Database, fetchedBySource: Parameters<typeof runSync>[0]["fetchedBySource"], hours: number) =>
  runSync({ db, fetchedBySource, now: () => later(hours) });

const admin = (db: Database, path: string, body?: unknown, now = NOW) =>
  apiResponse(
    { read: db, write: db, agentRunsDir: "/nonexistent", now: () => now, startRun: () => ({ runId: "r", logPath: "x" }) },
    new Request(`http://127.0.0.1:3001${path}`, {
      method: body === undefined ? "POST" : "PUT",
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    }),
  );
const get = (db: Database, path: string) => siteResponse(db, new Request(`http://localhost${path}`), () => NOW);

async function calledOff() {
  const db = memoryDb();
  await sync(db, { luma: [item("a", SHOW), item("other", { title: "Pottery for two", venueName: "Clay Studio" })] }, 0);
  const id = idOf(db, "a");
  expect((await admin(db, `/api/events/${id}/call-off`)).status).toBe(200);
  return { db, id };
}

describe("sync leaves an event that was called off alone", () => {
  test("while its site still lists it, at a new time too, until it is undone", async () => {
    const { db, id } = await calledOff();
    await sync(
      db,
      {
        luma: [
          item("a", { ...SHOW, startsAt: "2026-09-14T13:30:00.000Z" }),
          item("other", { title: "Pottery for two", venueName: "Clay Studio" }),
        ],
      },
      1,
    );
    expect(db.query("SELECT state, starts_at FROM event WHERE id = ?").get(id)).toEqual({
      state: "cancelled",
      starts_at: "2026-09-13T13:30:00.000Z",
    });
    expect(states(db)).toHaveLength(2);
    expect((await admin(db, `/api/events/${id}/call-off-undo`)).status).toBe(200);
    await sync(db, { luma: [item("a", { ...SHOW, startsAt: "2026-09-14T13:30:00.000Z" })] }, 2);
    expect(db.query("SELECT state, starts_at FROM event WHERE id = ?").get(id)).toEqual({
      state: "active",
      starts_at: "2026-09-14T13:30:00.000Z",
    });
  });

  test("when its site drops it, and when another site lists it: no new event, and the page keeps its facts", async () => {
    const { db, id } = await calledOff();
    for (const hour of [1, 2, 3]) await sync(db, { luma: [item("other", { title: "Pottery for two", venueName: "Clay Studio" })] }, hour);
    expect(db.query("SELECT state, venue_name, source FROM event_summary WHERE id = ?").get(id)).toEqual({
      state: "cancelled",
      venue_name: "Phoenix Arena",
      source: "luma",
    });
    await sync(db, { communitie: [item("b", SHOW)] }, 4);
    expect(idOf(db, "b")).toBe(id);
    expect(states(db)).toHaveLength(2);
    expect(db.query("SELECT COUNT(*) AS n FROM listing WHERE event_id = ? AND is_primary = 1").get(id)).toEqual({ n: 1 });
    expect(db.query("SELECT state FROM event WHERE id = ?").get(id)).toEqual({ state: "cancelled" });
  });

  test("when two sites move apart, both stay with it", async () => {
    const db = memoryDb();
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", SHOW)] }, 0);
    const id = idOf(db, "a");
    expect(idOf(db, "b")).toBe(id);
    await admin(db, `/api/events/${id}/call-off`);
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", { ...SHOW, startsAt: "2026-09-13T17:30:00.000Z" })] }, 1);
    expect(states(db)).toEqual([{ state: "cancelled" }]);
    expect(idOf(db, "b")).toBe(id);
  });
});

/** A source with no slot id of its own: the day of the start is the slot, as Luma, District, MeraEvents and Lamakaan have it. */
const dated = (id: string, startsAt: string, more: Parameters<typeof item>[1] = {}) =>
  item(id, { ...SHOW, startsAt, slotId: startsAt.slice(0, 10), ...more });
const SUNDAY = "2026-09-13T13:30:00.000Z";
const MONDAY = "2026-09-14T13:30:00.000Z";
const notices = (db: Database, memberId: string) =>
  db.query("SELECT kind, event_id AS eventId FROM notice WHERE member_id = ? ORDER BY id").all(memberId);
/** Saves the event for a new member half an hour in. */
function saver(db: Database, id: string) {
  const memberId = seedMember(db, NOW);
  expect(setEventSaved(db, memberId, id, true, later(0.5))).toBe(true);
  return memberId;
}

describe("a listing that moves to another day", () => {
  test("keeps its event where the slot is only the day, so members hear of it", async () => {
    const db = memoryDb();
    await sync(db, { luma: [dated("a", SUNDAY)] }, 0);
    const id = idOf(db, "a");
    const memberId = saver(db, id);
    for (const hour of [1, 2, 3]) await sync(db, { luma: [dated("a", MONDAY)] }, hour);
    expect(db.query("SELECT id, state, starts_at FROM event").all()).toEqual([{ id, state: "active", starts_at: MONDAY }]);
    expect(queueEventChanges(db, later(4))).toBe(1);
    expect(notices(db, memberId)).toEqual([{ kind: "event_changed", eventId: id }]);
    expect(memberEventChanges(db, memberId, later(4))[0]?.time?.was.startsAt).toBe(SUNDAY);
  });

  test("is a new event when there were several dates, the old one has begun, or the source has its own slot ids", async () => {
    const both = dated("a", SUNDAY);
    both.occurrences.push(...dated("a", MONDAY).occurrences);
    const third = dated("a", "2026-09-15T13:30:00.000Z");
    const several = memoryDb();
    await sync(several, { luma: [both] }, 0);
    await sync(several, { luma: [third] }, 1);
    expect(states(several)).toHaveLength(3);

    const begun = memoryDb();
    await sync(begun, { luma: [dated("a", SUNDAY)] }, 0);
    await sync(begun, { luma: [dated("a", MONDAY)] }, 122);
    expect(states(begun)).toHaveLength(2);

    const own = memoryDb();
    await sync(own, { luma: [item("a", { ...SHOW, slotId: "one" })] }, 0);
    await sync(own, { luma: [item("a", { ...SHOW, startsAt: MONDAY, slotId: "two" })] }, 1);
    expect(states(own)).toHaveLength(2);
  });

  test("leaves a called-off event behind once that day is over, and not before", async () => {
    const { db, id } = await calledOff();
    const next = "2026-09-20T13:30:00.000Z";
    const rolled = { luma: [item("a", { ...SHOW, startsAt: next })] };
    // Sunday 9:30 PM in Hyderabad, then Monday 1:30 AM.
    await sync(db, rolled, 124);
    expect(idOf(db, "a")).toBe(id);
    await sync(db, rolled, 128);
    expect(idOf(db, "a")).not.toBe(id);
    expect(db.query("SELECT state, starts_at FROM event WHERE id = ?").get(idOf(db, "a"))).toEqual({ state: "active", starts_at: next });
    expect(db.query("SELECT state, starts_at FROM event WHERE id = ?").get(id)).toEqual({ state: "cancelled", starts_at: SUNDAY });
    // Its page still says so, with no listing left.
    expect(eventDetailSchema.parse(await get(db, `/api/events/${id}?called_off=1`).json())).toMatchObject({
      status: "called_off",
      venue: { name: "Phoenix Arena" },
    });
    expect(await get(db, `/e/${id}`).text()).toContain("Called off. This event is not happening.");
  });
});

describe("an event that dedupe merges into another", () => {
  const LATE = "2026-09-13T17:30:00.000Z";
  async function merged(before: (db: Database, survivor: string, id: string) => void = () => {}) {
    const db = memoryDb();
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", { ...SHOW, startsAt: LATE })] }, 0);
    const [survivor, id] = [idOf(db, "a"), idOf(db, "b")];
    expect(id).not.toBe(survivor);
    const memberId = saver(db, id);
    before(db, survivor, memberId);
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", SHOW)] }, 1);
    return { db, survivor, id, memberId };
  }

  test("is not shown as gone: the member hears what moved, and their plan is for the other one", async () => {
    const { db, survivor, id, memberId } = await merged((db, _, member) => {
      expect(setGoingAlone(db, member, idOf(db, "b"), true, later(0.5)).ok).toBe(true);
      db.exec(`INSERT INTO organiser (id, slug, name, created_at, updated_at) VALUES ('org', 'org', 'Another host', '2026-01-01', '2026-01-01');
               INSERT INTO organiser (id, slug, name, created_at, updated_at) VALUES ('its', 'its', 'Its own host', '2026-01-01', '2026-01-01');
               UPDATE event SET organiser_id = 'org' WHERE id = '${idOf(db, "b")}';
               UPDATE event SET organiser_id = 'its' WHERE id = '${idOf(db, "a")}'`);
    });
    expect(db.query("SELECT state, merged_into FROM event WHERE id = ?").get(id)).toEqual({ state: "delisted", merged_into: survivor });
    expect(listGoneSaves(db, memberId, later(1))).toEqual([]);
    expect(queueEventChanges(db, later(1.01))).toBe(1);
    expect(queueEventChanges(db, later(5))).toBe(0);
    expect(notices(db, memberId)).toEqual([{ kind: "event_changed", eventId: survivor }]);
    expect(memberEventChanges(db, memberId, later(5))[0]).toMatchObject({
      eventId: survivor,
      time: { was: { startsAt: LATE }, now: { startsAt: SUNDAY } },
    });
    expect(listSavedEvents(db, memberId, later(5)).map((save) => save.eventId)).toEqual([survivor]);
    expect(db.query("SELECT event_id, tell_host FROM going_alone").all()).toEqual([{ event_id: survivor, tell_host: 0 }]);
    expect(db.query("SELECT event_id FROM event_told").all()).toEqual([{ event_id: survivor }]);
    // A later move of that event reaches them too.
    await sync(db, { luma: [item("a", { ...SHOW, startsAt: MONDAY })], district: [item("b", { ...SHOW, startsAt: MONDAY })] }, 6);
    expect(queueEventChanges(db, later(7))).toBe(1);
  });

  const typed = (db: Database, id: string) =>
    db.query("SELECT organiser_id AS host, series_id AS series, newcomer_note AS note, find_us AS line FROM event WHERE id = ?").get(id);
  /** A host with a series, attached to an event with a note and a line. */
  function attach(db: Database, id: string, host: string, words: { note: string | null; line: string | null } | null, series = true) {
    const at = NOW.toISOString();
    db.query("INSERT INTO organiser (id, slug, name, created_at, updated_at) VALUES (?1, ?1, ?1, ?2, ?2)").run(host, at);
    const seriesId = series ? createSeries(db, { organiserId: host, title: host, ruleText: null, defaultVenueId: null }, at) : null;
    const input = { organiserId: host, seriesId, newcomerNote: words?.note ?? null, findUs: words?.line ?? null };
    expect(attachEvent(db, id, input, at)).toEqual({ ok: true });
    return seriesId;
  }

  test("brings its host, series, note, line on finding the host and reel along, and the member's word to that host", async () => {
    let series: string | null = null;
    let reelId = "";
    const { db, survivor, id, memberId } = await merged((world, _, member) => {
      const late = idOf(world, "b");
      series = attach(world, late, "ours", { note: "Ask for the host", line: "The long table" });
      expect(setGoingAlone(world, member, late, true, later(0.5)).ok).toBe(true);
      reelId = addReel(world, late, "REEL01", NOW);
      expect(listReels(world, member, undefined, NOW).reels.map((reel) => reel.eventId)).toEqual([late]);
    });
    expect(series).not.toBeNull();
    expect(typed(db, survivor)).toEqual({ host: "ours", series, note: "Ask for the host", line: "The long table" });
    expect(listReels(db, memberId, undefined, later(1)).reels).toMatchObject([{ id: reelId, eventId: survivor, hostId: "ours" }]);
    expect(setReelSaved(db, memberId, reelId, true, later(1))).toBe(true);
    expect(reelList(db, later(1))).toMatchObject([{ id: reelId, eventId: survivor, onFeed: true }]);
    expect(publishReel(db, survivor, "REEL01", later(1))).toEqual({ ok: true, reelId });
    expect(publishReel(db, id, "REEL01", later(1))).toEqual({ ok: false, error: "not_listable" });
    queueEventChanges(db, later(1.01));
    expect(db.query("SELECT event_id, tell_host FROM going_alone").all()).toEqual([{ event_id: survivor, tell_host: 1 }]);
    // Once only: what the operator then empties stays empty.
    attachEvent(db, survivor, { organiserId: "ours", seriesId: null, newcomerNote: null, findUs: null }, later(2).toISOString());
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", SHOW)] }, 3);
    expect(typed(db, survivor)).toEqual({ host: "ours", series: null, note: null, line: null });
  });

  test("changes nothing the operator typed on the event that is kept, whose host gets the views of the reel", async () => {
    let kept: unknown;
    let reelId = "";
    const { db, survivor, memberId } = await merged((world, winner) => {
      reelId = addReel(world, idOf(world, "b"), "REEL01", NOW);
      attach(world, idOf(world, "b"), "theirs", { note: "Their note", line: "Their table" });
      attach(world, winner, "mine", { note: "My note", line: "My table" });
      kept = typed(world, winner);
    });
    expect(typed(db, survivor)).toEqual(kept);
    expect(listReels(db, memberId, undefined, later(1)).reels).toMatchObject([{ id: reelId, eventId: survivor, hostId: "mine" }]);
    recordMemberStats(db, memberId, { views: [{ kind: "reel_seen", id: reelId, source: "reel" }], searches: [] }, later(1));
    const day = istCalendarDate(later(1));
    const seen = (host: string) => hostNumbers(db, host, { from: day, to: day }, [])?.reelSeen;
    expect([seen("mine"), seen("theirs")]).toMatchObject([
      { people: 1, times: 1 },
      { people: 0, times: 0 },
    ]);
  });

  test("brings each empty field alone: a series only to its own host, a line only to the same door", async () => {
    let theirs: string | null = null;
    const other = await merged((world, winner) => {
      attach(world, idOf(world, "b"), "theirs", { note: "Their note", line: null });
      attach(world, winner, "mine", { note: null, line: "My table" }, false);
    });
    expect(typed(other.db, other.survivor)).toEqual({ host: "mine", series: null, note: "Their note", line: "My table" });
    const same = await merged((world, winner) => {
      theirs = attach(world, idOf(world, "b"), "theirs", null);
      attachEvent(world, winner, { organiserId: "theirs", seriesId: null, newcomerNote: "Mine" }, NOW.toISOString());
    });
    expect(typed(same.db, same.survivor)).toEqual({ host: "theirs", series: theirs, note: "Mine", line: null });
    // The line was for the place the event had before it moved to this one.
    const db = memoryDb();
    const elsewhere = { ...SHOW, venueName: "Clay Studio" };
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", elsewhere)] }, 0);
    attach(db, idOf(db, "b"), "theirs", { note: null, line: "By the kiln" });
    const survivor = idOf(db, "a");
    await sync(db, { luma: [item("a", SHOW)], district: [item("b", SHOW)] }, 1);
    expect(typed(db, survivor)).toMatchObject({ host: "theirs", line: null });
  });

  test("answers with the other one when the app asks by the old id, called off or not", async () => {
    const { db, survivor, id } = await merged();
    const detail = async () => {
      const response = await get(db, `/api/events/${id}?called_off=1`);
      return response.status === 200 ? eventDetailSchema.parse(await response.json()) : null;
    };
    expect((await detail())?.id).toBe(survivor);
    db.query("UPDATE event SET state = 'cancelled' WHERE id = ?").run(survivor);
    expect(await detail()).toMatchObject({ id: survivor, status: "called_off" });
    expect((await get(db, `/api/events/${id}`)).status).toBe(404);
  });

  test("leads from its old page and calendar file to the other one, called off or not, with the query it was opened with", async () => {
    const { db, survivor, id } = await merged();
    const at = (path: string) => [get(db, path).status, get(db, path).headers.get("location")];
    const moved = () => {
      expect(at(`/e/${id}`)).toEqual([302, `/e/${survivor}`]);
      expect(at(`/e/${id}/?ref=a%20b&to=//evil.example`)).toEqual([302, `/e/${survivor}?ref=a%20b&to=//evil.example`]);
      expect(at(`/i/${id}`)).toEqual([302, `/i/${survivor}`]);
      expect(at(`/e/${id}.ics?x=1`)).toEqual([302, `/e/${survivor}.ics?x=1`]);
      expect(get(db, `/e/${survivor}`).status).toBe(200);
    };
    moved();
    expect(get(db, `/e/${survivor}.ics`).status).toBe(200);
    db.query("UPDATE event SET state = 'cancelled' WHERE id = ?").run(survivor);
    moved();
    // Nowhere to go: the other one is not public either.
    db.query("UPDATE event SET state = 'delisted' WHERE id = ?").run(survivor);
    expect(at(`/e/${id}`)).toEqual([404, null]);
    db.query("UPDATE event SET merged_into = ? WHERE id = ?").run(id, survivor);
    expect(at(`/e/${id}`)).toEqual([404, null]);
  });

  test("a member with a plan for both keeps one, and one merged into a called-off event is told that", async () => {
    const both = await merged((db, survivor, member) => {
      expect(setEventSaved(db, member, survivor, true, later(0.6))).toBe(true);
    });
    expect(queueEventChanges(both.db, later(2))).toBe(1);
    expect(both.db.query("SELECT event_id FROM event_save").all()).toEqual([{ event_id: both.survivor }]);

    const off = await merged((db, survivor) => {
      db.query("UPDATE event SET state = 'cancelled' WHERE id = ?").run(survivor);
    });
    expect(queueEventChanges(off.db, later(2))).toBe(1);
    expect(queueEventChanges(off.db, later(3))).toBe(0);
    expect(notices(off.db, off.memberId)).toEqual([{ kind: "event_called_off", eventId: off.survivor }]);
    expect(listGoneSaves(off.db, off.memberId, later(3)).map((save) => [save.eventId, save.status])).toEqual([
      [off.survivor, "called_off"],
    ]);
  });

  test("points at the last one of a chain, and at nothing once it is back", async () => {
    const { db, survivor, id } = await merged();
    // The survivor merges into a third one in turn.
    await sync(db, { communitie: [item("c", { ...SHOW, startsAt: MONDAY })] }, 2);
    const third = idOf(db, "c");
    await sync(
      db,
      {
        communitie: [item("c", { ...SHOW, startsAt: MONDAY })],
        luma: [item("a", { ...SHOW, startsAt: MONDAY })],
        district: [item("b", { ...SHOW, startsAt: MONDAY })],
      },
      3,
    );
    const pointers = db.query("SELECT id, state, merged_into FROM event WHERE merged_into IS NOT NULL ORDER BY id").all();
    const kept = [survivor, third].find((one) => idOf(db, "a") === one)!; // one of the two holds the group
    const lost = [survivor, third].find((one) => one !== kept)!;
    expect(pointers).toEqual([id, lost].sort().map((one) => ({ id: one, state: "delisted", merged_into: kept })));
    // Its own old listing comes back on its own.
    db.query("UPDATE listing SET event_id = ? WHERE src_event_id = 'b'").run(id);
    await sync(db, { district: [item("b", { ...SHOW, startsAt: LATE })] }, 4);
    expect(db.query("SELECT state, merged_into FROM event WHERE id = ?").get(id)).toEqual({ state: "active", merged_into: null });
  });
});

describe("a mute", () => {
  test("hides a delisted event from Saved, by the source or the venue it had", async () => {
    for (const [field, value] of [
      ["venue", "phoenix"],
      ["source", "luma"],
    ] as const) {
      const db = memoryDb();
      const other = item("other", { title: "Pottery for two", venueName: "Clay Studio" });
      await sync(db, { luma: [item("a", SHOW), other] }, 0);
      const memberId = saver(db, idOf(db, "a"));
      for (const hour of [1, 2]) await sync(db, { luma: [other] }, hour);
      expect(listGoneSaves(db, memberId, later(3))).toMatchObject([{ status: "delisted", venueName: "Phoenix Arena" }]);
      addMuteRule(db, field, value);
      expect(listGoneSaves(db, memberId, later(3))).toEqual([]);
    }
  });

  test("and a source that is off do not stop the news that an event is called off", async () => {
    const db = memoryDb();
    await sync(db, { luma: [item("a", SHOW)] }, 0);
    const id = idOf(db, "a");
    const memberId = saver(db, id);
    addMuteRule(db, "title", "standup");
    db.exec("UPDATE source SET is_enabled = 0 WHERE key = 'luma'");
    expect(getEvent(db, id, later(1)).toTell).toBe(1);
    expect(await (await admin(db, `/api/events/${id}/call-off`, undefined, later(1))).json()).toEqual({ members: 1 });
    expect(queueEventChanges(db, later(2))).toBe(1);
    expect(listGoneSaves(db, memberId, later(2))).toMatchObject([{ eventId: id, status: "called_off" }]);
  });
});

describe("what the public sees", () => {
  test("its own page says so, and it is in no list, feed, search, map or sitemap", async () => {
    const { db, id } = await calledOff();
    const page = await get(db, `/e/${id}`).text();
    // The first of the large lines, before the day somebody could take as still on.
    expect(page).toContain('<div class="essentials"><p>Called off. This event is not happening.</p>');
    expect(page).toContain("https://schema.org/EventCancelled");
    for (const gone of ['"offers"', "/go/", ".ics", "/map?event", "Book on", "Getting home", "Member reviews"])
      expect(page).not.toContain(gone);
    for (const path of [
      "/",
      "/api/events?limit=100",
      "/api/events?q=standup",
      "/events.ics",
      "/sitemap.xml",
      "/api/map",
      "/map",
      "/tools/search_events",
    ]) {
      const body = await get(db, path).text();
      expect({ path, found: body.includes(id) || body.includes("Standup Night") }).toEqual({ path, found: false });
    }
    expect(get(db, `/e/${id}.ics`).status).toBe(404);
  });

  test("the API answers it only to a caller that asks for it, so an older app keeps its 404", async () => {
    const { db, id } = await calledOff();
    expect(get(db, `/api/events/${id}`).status).toBe(404);
    const off = eventDetailSchema.parse(await get(db, `/api/events/${id}?called_off=1`).json());
    expect(off).toMatchObject({ id, status: "called_off", venue: { name: "Phoenix Arena" }, source: { name: "luma" } });
    expect(eventDetailSchema.parse(await get(db, `/api/events/a?called_off=1`).json()).id).toBe(id);
    const on = eventDetailSchema.parse(await get(db, `/api/events/${idOf(db, "other")}?called_off=1`).json());
    expect(on.status).toBeUndefined();
    // Someone may be on their way, so a mute does not hide that it is off. It keeps it out of the lists as before.
    addMuteRule(db, "title", "standup");
    expect(get(db, `/api/events/${id}?called_off=1`).status).toBe(200);
    expect(get(db, `/e/${id}`).status).toBe(200);
    expect(get(db, `/api/events/${id}`).status).toBe(404);
  });

  test("when a site last printed it, and nothing for one added by hand", async () => {
    const db = memoryDb();
    await sync(db, { luma: [item("a", SHOW)] }, 0);
    await sync(db, { district: [item("c", { title: "Another thing", venueName: "Clay Studio" })] }, 30);
    const read = async (id: string) => eventDetailSchema.parse(await get(db, `/api/events/${id}`).json()).checked_at;
    expect(await read(idOf(db, "a"))).toBe(later(0).toISOString());
    db.exec("UPDATE listing SET source_id = (SELECT id FROM source WHERE key = 'manual') WHERE src_event_id = 'a'");
    expect(await read(idOf(db, "a"))).toBeNull();
  });
});

describe("the admin", () => {
  test("says how many will hear, why it is hidden, and takes it back", async () => {
    const db = memoryDb();
    await sync(db, { luma: [item("a", SHOW)] }, 0);
    const id = idOf(db, "a");
    const memberId = seedMember(db, NOW);
    db.query("INSERT INTO event_save (member_id, event_id, created_at) VALUES (?, ?, '2026-09-01T00:00:00.000Z')").run(memberId, id);
    expect(getEvent(db, id, NOW)).toMatchObject({ toTell: 1, listed: true });
    expect(await (await admin(db, `/api/events/${id}/call-off`)).json()).toEqual({ members: 1 });
    expect(hiddenReasons(db, id)).toEqual(["called off by the operator"]);
    expect((await admin(db, `/api/events/${id}/call-off`)).status).toBe(409);
    expect((await admin(db, `/api/events/${id}/call-off-undo`)).status).toBe(200);
    expect((await admin(db, `/api/events/${id}/call-off-undo`)).status).toBe(409);
    expect((await admin(db, "/api/events/nope/call-off")).status).toBe(404);
    expect(getEvent(db, id, new Date("2026-09-20T00:00:00.000Z")).toTell).toBeNull();
    expect((await admin(db, `/api/events/${id}/call-off`, undefined, new Date("2026-09-20T00:00:00.000Z"))).status).toBe(409);
    expect(db.query("SELECT action, subject_kind, subject_id FROM operator_action ORDER BY id").all()).toEqual([
      { action: "event_call_off", subject_kind: "event", subject_id: id },
      { action: "event_call_off_undo", subject_kind: "event", subject_id: id },
    ]);
  });
});
