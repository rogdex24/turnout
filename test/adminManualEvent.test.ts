import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { eventDetailSchema } from "@turnout/contract/events";
import { getEvent, hostLinkFrom, listRuns } from "../src/admin/api.js";
import { apiResponse } from "../src/admin/server.js";
import { createOrganiser, createSeries, updateOrganiser } from "../src/catalog/organiser.js";
import { runSync } from "../src/ingestion/sync.js";
import { createMember } from "../src/social/members.js";
import { setRsvp } from "../src/social/rsvp.js";
import { siteResponse } from "../src/web/index.js";
import { item } from "./adminHelpers.js";
import { indianMobile } from "./appHelpers.js";
import { memoryDb } from "./helpers.js";

const NOW = new Date("2026-09-08T12:00:00.000Z");
const EVENT = {
  title: "Terrace open mic",
  startsAt: "2026-09-13T19:00",
  endsAt: null,
  venue: "Asha's terrace",
  address: "Road 12, Banjara Hills",
  category: "music",
  priceInr: 0,
  host: "Terrace Sessions",
  link: "@terrace.sessions",
  description: "DM us to join.",
};
type Change = Partial<Record<keyof typeof EVENT | "findUs", unknown>>;

const send = (db: Database, method: string, path: string, body: unknown, now = NOW) =>
  apiResponse(
    { read: db, write: db, agentRunsDir: "/nonexistent", now: () => now, startRun: () => ({ runId: "r", logPath: "x" }) },
    new Request(`http://127.0.0.1:3001${path}`, { method, headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
  );

async function added(db: Database, change: Change = {}): Promise<string> {
  const response = await send(db, "POST", "/api/events", { ...EVENT, ...change });
  expect(response.status).toBe(201);
  return ((await response.json()) as { eventId: string }).eventId;
}

const detail = async (db: Database, id: string) => {
  const response = siteResponse(db, new Request(`http://localhost/api/events/${id}`), () => NOW);
  return response.status === 200 ? eventDetailSchema.parse(await response.json()) : null;
};

test("the link field reads a number, an Instagram name, a link to either app, or a booking page", () => {
  const phone = indianMobile();
  const digits = phone.replace(/\D/g, "").slice(-10);
  for (const typed of [phone, digits, `0${digits}`, ` ${digits.slice(0, 5)} ${digits.slice(5)} `]) {
    expect(hostLinkFrom(typed)).toBe(`https://wa.me/91${digits}`);
  }
  for (const typed of ["some.host", "@Some.Host", "instagram.com/some.host"]) {
    expect(hostLinkFrom(typed)).toBe("https://www.instagram.com/some.host/");
  }
  expect(hostLinkFrom("https://chat.whatsapp.com/abc")).toBe("https://chat.whatsapp.com/abc");
  expect(hostLinkFrom(" https://lu.ma/abc?tk=1 ")).toBe("https://lu.ma/abc?tk=1");
  for (const typed of [
    "12345",
    "just show up",
    "javascript:alert(1)",
    "https://",
    "http://lu.ma/abc",
    "https://localhost/abc",
    "https://127.0.0.1/abc",
    "https://name:word@example.com/abc",
  ])
    expect(hostLinkFrom(typed)).toBeNull();
});

describe("an event added by hand", () => {
  test("is listed like any other, with its host, area and link, and is no sync run", async () => {
    const db = memoryDb();
    const event = await detail(db, await added(db));
    expect(event).toMatchObject({
      title: "Terrace open mic",
      starts_at: "2026-09-13T13:30:00.000Z",
      category: "music",
      venue: { name: "Asha's terrace", area: "banjara-hills" },
      is_free: true,
      description: "DM us to join.",
      ticket_url: "https://www.instagram.com/terrace.sessions/",
    });
    expect(event?.organiser?.name).toBe("Terrace Sessions");
    expect(db.query("SELECT instagram FROM organiser").all()).toEqual([{ instagram: "terrace.sessions" }]);
    expect(listRuns(db, new URLSearchParams()).runs).toEqual([]);
  });

  test("the site names the host's app where it would name a source", async () => {
    const db = memoryDb();
    const id = await added(db);
    const get = (path: string) => siteResponse(db, new Request(`http://localhost${path}`), () => NOW);
    expect(await get(`/e/${id}`).text()).toContain("Message the host on Instagram");
    expect(JSON.stringify(await get("/api/map").json())).toContain('"source":"Instagram"');
  });

  test("one with a booking page has Book, named by that page, and nobody can say they are coming to it", async () => {
    const db = memoryDb();
    const get = (path: string) => siteResponse(db, new Request(`http://localhost${path}`), () => NOW);
    const member = createMember(db, indianMobile(), NOW).id;
    for (const [link, name] of [
      ["https://www.tickets.example.com/terrace", "tickets.example.com"],
      ["https://lu.ma/terrace", "luma"],
      ["https://forms.gle/abc", "Google Forms"],
    ]) {
      const id = await added(db, { link, title: `Terrace ${name}` });
      const event = await detail(db, id);
      expect(event).toMatchObject({ ticket_url: link, source: { name, url: link } });
      const page = await get(`/e/${id}`).text();
      expect(page).toContain(`Book on ${name === "luma" ? "Luma" : name}`);
      expect(page).not.toContain("Message the host");
      expect(JSON.stringify(await get("/api/map").json())).toContain(`"source":"${name}"`);
      expect(setRsvp(db, member, id, { share: false }, NOW)).toEqual({ ok: false, error: "has_booking_page" });
    }
    // Its Instagram name is not guessed from a booking page.
    expect(db.query("SELECT instagram FROM organiser").all()).toEqual([{ instagram: null }]);
  });

  test("an edit changes the same event, and a new host replaces the old one on it", async () => {
    const db = memoryDb();
    const id = await added(db);
    const phone = indianMobile();
    const change = { title: "Terrace jam", startsAt: "2026-09-14T18:00", priceInr: 200, host: "New Host", link: phone };
    expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, ...change })).status).toBe(200);
    const event = await detail(db, id);
    expect(event).toMatchObject({ title: "Terrace jam", starts_at: "2026-09-14T12:30:00.000Z", is_free: false, price_min: 200 });
    expect(event?.ticket_url).toBe(`https://wa.me/${phone.replace(/\D/g, "")}`);
    expect(event?.organiser?.name).toBe("New Host");
    expect(db.query("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 1 });
  });

  test("an edit keeps the host and series the operator set, a renamed host stays one host, and another name moves it", async () => {
    const db = memoryDb();
    const id = await added(db);
    const other = createOrganiser(db, "real-host", { name: "Real Host" }, NOW.toISOString());
    const series = createSeries(db, { organiserId: other!, title: "Fridays", ruleText: null, defaultVenueId: null }, NOW.toISOString());
    const place = () => db.query("SELECT organiser_id AS host, series_id AS series, newcomer_note AS note FROM event WHERE id = ?").get(id);
    const hosts = () => (db.query("SELECT COUNT(*) AS n FROM organiser").get() as { n: number }).n;
    const attach = { organiserId: other, seriesId: series, newcomerNote: "Come early." };
    expect((await send(db, "PUT", `/api/events/${id}/host`, attach)).status).toBe(200);
    updateOrganiser(db, other!, { name: "Real Host HYD" }, NOW.toISOString());
    // The form starts from the host the event has now, by its new name.
    expect(getEvent(db, id, new Date()).event).toMatchObject({ host: "Real Host HYD" });
    const before = hosts();
    expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, host: "Real Host HYD" })).status).toBe(200);
    expect(place()).toEqual({ host: other, series, note: "Come early." });
    await added(db, { host: "Real Host HYD", startsAt: "2026-09-20T19:00" });
    expect(hosts()).toBe(before);
    expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, host: "Third Host" })).status).toBe(200);
    expect(place()).toMatchObject({ series: null, note: "Come early." });
    expect((await detail(db, id))?.organiser?.name).toBe("Third Host");
  });

  test("the line on how to find the host is saved with the event, stays when it is not sent, and refuses a number", async () => {
    const db = memoryDb();
    const id = await added(db, { findUs: "The terrace stairs, behind the cafe" });
    const line = async () => (await detail(db, id))?.newcomer.find_us;
    expect(await line()).toBe("The terrace stairs, behind the cafe");
    expect(getEvent(db, id, NOW).event).toMatchObject({ find_us: "The terrace stairs, behind the cafe" });
    expect((await send(db, "PUT", `/api/events/${id}`, EVENT)).status).toBe(200);
    expect(await line()).toBe("The terrace stairs, behind the cafe");
    expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, findUs: indianMobile() })).status).toBe(400);
    expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, findUs: "" })).status).toBe(200);
    expect(await line()).toBeNull();
    // The host's line comes back into view with one tap once it is old.
    const { id: host } = db.query("SELECT id FROM organiser").get() as { id: string };
    const { venueId } = db.query("SELECT venue_id AS venueId FROM event").get() as { venueId: string };
    updateOrganiser(db, host, { findUs: { line: "The gate", venueId } }, "2026-01-01T00:00:00.000Z");
    expect(await line()).toBeNull();
    expect((await send(db, "POST", `/api/organisers/${host}/find-us-checked`, {})).status).toBe(200);
    expect(await line()).toBe("The gate");
    expect((await send(db, "POST", "/api/organisers/nobody/find-us-checked", {})).status).toBe(404);
  });

  test("a name that only looks like another host's is refused, and saving an untouched form never changes the host", async () => {
    const db = memoryDb();
    const id = await added(db, { host: "Hyderabad హైకర్స్" });
    const save = (host: string) => send(db, "PUT", `/api/events/${id}`, { ...EVENT, host });
    expect((await save("Hyderabad రన్నర్స్")).status).toBe(409);
    expect((await detail(db, id))?.organiser?.name).toBe("Hyderabad హైకర్స్");
    // Added on the Hosts page with a slug of its own, it is found by its name.
    const runners = createOrganiser(db, "hyderabad-runners", { name: "Hyderabad రన్నర్స్" }, NOW.toISOString()) as string;
    expect((await save("Hyderabad రన్నర్స్")).status).toBe(200);
    for (const name of ["రన్నర్స్", "Terrace Sessions"]) {
      createOrganiser(db, `twin-${name.length}`, { name }, NOW.toISOString());
      updateOrganiser(db, runners, { name }, NOW.toISOString());
      expect((await save(name)).status).toBe(200);
      expect(db.query("SELECT organiser_id FROM event").get()).toEqual({ organiser_id: runners });
    }
  });

  test("once it has started its date is fixed, and the rest can still be changed or taken down", async () => {
    const db = memoryDb();
    const id = await added(db);
    const edit = (change: object, now = NOW) => send(db, "PUT", `/api/events/${id}`, { ...EVENT, ...change }, now);
    expect((await edit({ startsAt: "2026-09-08T10:00" })).status).toBe(400);
    const started = new Date("2026-09-13T13:30:00.000Z");
    expect((await edit({ startsAt: "2026-09-20T19:00" }, started)).status).toBe(409);
    expect(db.query("SELECT starts_at FROM event").get()).toEqual({ starts_at: "2026-09-13T13:30:00.000Z" });
    expect((await edit({ state: "delisted" }, started)).status).toBe(200);
    expect(await detail(db, id)).toBeNull();
  });

  test("taking it down hides it through a sync, and it can be put back", async () => {
    const db = memoryDb();
    const id = await added(db);
    expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, state: "delisted" })).status).toBe(200);
    await runSync({ db, now: () => NOW, fetchedBySource: { luma: [item("a", { title: "Pottery evening" })] } });
    expect(await detail(db, id)).toBeNull();
    expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, state: "active" })).status).toBe(200);
    expect(await detail(db, id)).not.toBeNull();
  });

  test("a corrected address moves the venue's area, unless another event uses the venue too", async () => {
    const db = memoryDb();
    const id = await added(db);
    const venue = () => db.query("SELECT address, area, geocode_state AS state FROM venue WHERE name = ?").get(EVENT.venue);
    const fixed = { ...EVENT, address: "Lane 3, Madhapur" };
    expect((await send(db, "PUT", `/api/events/${id}`, fixed)).status).toBe(200);
    expect(venue()).toEqual({ address: "Lane 3, Madhapur", area: "madhapur", state: "approximate" });
    expect((await detail(db, id))?.venue).toMatchObject({ area: "madhapur" });
    await added(db, { host: "Another Host", startsAt: "2026-09-20T19:00", address: "Lane 3, Madhapur" });
    expect((await send(db, "PUT", `/api/events/${id}`, EVENT)).status).toBe(200);
    expect(venue()).toMatchObject({ address: "Lane 3, Madhapur", area: "madhapur" });
  });

  test("it never merges with a site's listing or with another one added by hand, whatever the site does", async () => {
    const db = memoryDb();
    const first = await added(db);
    const second = await added(db, { startsAt: "2026-09-13T20:30" });
    const held = () => db.query("SELECT id, starts_at, booking_url FROM listable_event WHERE source = 'manual' ORDER BY starts_at").all();
    const before = held();
    const twin = (startsAt: string) => item("twin", { title: EVENT.title, venueName: EVENT.venue, startsAt });
    for (const startsAt of ["2026-09-13T13:30:00.000Z", "2026-09-13T15:00:00.000Z", "2026-09-20T13:30:00.000Z"]) {
      await runSync({ db, now: () => NOW, fetchedBySource: { luma: [twin(startsAt)] } });
      expect(held()).toEqual(before);
      expect(db.query("SELECT COUNT(*) AS n FROM listable_event").get()).toEqual({ n: 3 });
    }
    for (const id of [first, second]) {
      expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, startsAt: "2026-09-14T19:00" })).status).toBe(200);
    }
  });

  test("refuses a time that has passed, an end before the start, no real venue, a bad link and an unknown field", async () => {
    const db = memoryDb();
    const bad = [
      { startsAt: "2026-09-08T10:00" },
      { startsAt: "2026-02-30T10:00" },
      { endsAt: "2026-09-13T18:00" },
      { venue: "Venue TBA" },
      { link: "just show up" },
      { host: "!!!" },
      { priceInr: -1 },
      { category: "party" },
      { extra: 1 },
    ];
    for (const change of bad) expect((await send(db, "POST", "/api/events", { ...EVENT, ...change })).status).toBe(400);
    expect(db.query("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 0 });
    expect(db.query("SELECT COUNT(*) AS n FROM organiser").get()).toEqual({ n: 0 });
  });

  test("a sync leaves it listed, and an event a site lists cannot be edited here", async () => {
    const db = memoryDb();
    const id = await added(db);
    await runSync({ db, now: () => NOW, fetchedBySource: { luma: [item("a", { title: "Pottery evening" })] } });
    await runSync({ db, now: () => NOW, fetchedBySource: { luma: [item("a", { title: "Pottery evening" })] } });
    expect(await detail(db, id)).not.toBeNull();
    const synced = db.query("SELECT id FROM event WHERE title = 'Pottery evening'").get() as { id: string };
    expect((await send(db, "PUT", `/api/events/${synced.id}`, EVENT)).status).toBe(409);
    expect((await send(db, "PUT", "/api/events/nope", EVENT)).status).toBe(404);
  });
});

test("an event added by hand can be called off, and is not edited until that is undone", async () => {
  const db = memoryDb();
  const id = await added(db);
  expect((await send(db, "POST", `/api/events/${id}/call-off`, {})).status).toBe(200);
  expect(await detail(db, id)).toBeNull();
  expect((await send(db, "PUT", `/api/events/${id}`, { ...EVENT, state: "active" })).status).toBe(409);
  expect((await send(db, "POST", `/api/events/${id}/call-off-undo`, {})).status).toBe(200);
  expect((await detail(db, id))?.title).toBe(EVENT.title);
});
