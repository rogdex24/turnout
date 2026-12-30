import { expect, test } from "bun:test";
import { eventDetailSchema, eventListResponseSchema, organiserDetailSchema } from "@turnout/contract/events";
import { confirmFindUsAction, createOrganiserAction, listOrganisers, setEventHostAction, updateOrganiserAction } from "../src/admin/api.js";
import { NONE } from "../src/admin/ui/lib/choice.js";
import { hostQuestions } from "../src/admin/ui/lib/host-questions.js";
import { attachEvent, createSeries, organiserSlug, resolveOrganiserId } from "../src/catalog/organiser.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import type { FetchedItem } from "../src/ingestion/sources/types.js";
import { runSync } from "../src/ingestion/sync.js";
import { siteResponse } from "../src/web/index.js";
import { loadNewcomerDetails } from "../src/web/queries.js";
import { indianMobile } from "./appHelpers.js";
import { memoryDb } from "./helpers.js";

const AT = "2026-09-08T12:00:00.000Z";
const NOW = () => new Date(AT);
const STARTS = "2026-09-12T13:30:00.000Z";

function hosted(id: string, host: string | null): FetchedItem {
  return {
    id,
    raw: { id },
    occurrences: [
      {
        sourceEventId: id,
        sourceSlotId: "s1",
        slug: id,
        title: id === "a" ? "Board games a" : "Pottery evening b",
        description: null,
        timeKind: "timed",
        startsAt: id === "a" ? STARTS : "2026-09-13T11:00:00.000Z",
        endsAt: null,
        venueName: "Phoenix Arena",
        address: "Gachibowli, Hyderabad",
        latitude: null,
        longitude: null,
        categories: [],
        tags: [],
        priceMin: null,
        isFree: true,
        sourceUrl: `https://example.test/${id}`,
        organiser: host,
      },
    ],
  };
}

const organiserOf = (db: ReturnType<typeof memoryDb>, eventTitle: string) =>
  db.query("SELECT o.* FROM event e JOIN organiser o ON o.id = e.organiser_id WHERE e.title = ?").get(eventTitle) as Record<
    string,
    unknown
  > | null;

test("a host name becomes a slug, and a name with no Latin letters or digits gives none", () => {
  expect(organiserSlug("  The Board Room Club!  ")).toBe("the-board-room-club");
  expect(organiserSlug("Café Ludo")).toBe("cafe-ludo");
  expect(organiserSlug("!!!")).toBe("");
});

test("an organiser slug is unique, and the same host name maps to one organiser", () => {
  const db = memoryDb();
  const first = resolveOrganiserId(db, "Board Room Club", AT);
  expect(resolveOrganiserId(db, "board room club!", AT)).toBe(first);
  expect(() =>
    db.query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES ('x', 'Other', 'board-room-club', ?1, ?1)").run(AT),
  ).toThrow("UNIQUE");
  expect(() =>
    db.query("INSERT INTO organiser (id, name, slug, created_at, updated_at) VALUES ('y', 'Bad', 'Has Space', ?1, ?1)").run(AT),
  ).toThrow("CHECK");
  expect(() => db.query("UPDATE organiser SET skill_level = 'wizard'").run()).toThrow("CHECK");
  db.close();
});

test("sync maps a source's host to an organiser and never overwrites what the operator set", async () => {
  const db = memoryDb();
  await runSync({ db, now: NOW, fetchedBySource: { communitie: [hosted("a", "Board Room Club"), hosted("b", null)] } });
  const created = organiserOf(db, "Board games a");
  expect(created).toMatchObject({ name: "Board Room Club", slug: "board-room-club", newcomer_note: null });
  expect(organiserOf(db, "Pottery evening b")).toBeNull();

  // The operator renames the host, fills its newcomer fields, and moves event b to a host of their own.
  updateOrganiserAction(db, created!.id as string, { name: "The Board Room", newcomerNote: "Ask for Priya at the door." }, NOW());
  const { id: other } = createOrganiserAction(db, { name: "Dice Club" }, NOW());
  setEventHostAction(
    db,
    (db.query("SELECT id FROM event WHERE title = 'Pottery evening b'").get() as { id: string }).id,
    {
      organiserId: other,
      seriesId: null,
      newcomerNote: null,
    },
    NOW(),
  );

  // The source now names another host for b and the same one for a.
  await runSync({ db, now: NOW, fetchedBySource: { communitie: [hosted("a", "Board Room Club"), hosted("b", "Someone Else")] } });
  expect(organiserOf(db, "Board games a")).toMatchObject({ name: "The Board Room", newcomer_note: "Ask for Priya at the door." });
  expect(organiserOf(db, "Pottery evening b")).toMatchObject({ name: "Dice Club" });
  db.close();
});

test("an event takes its host from another listing of it when its primary listing names none", async () => {
  const db = memoryDb();
  const listing = (host: string | null) => [hosted("a", host)];
  // Communitie outranks District, so its listing is the primary one.
  await runSync({ db, now: NOW, fetchedBySource: { communitie: listing(null), district: listing("Board Room Club") } });
  expect(db.query("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 1 });
  expect(db.query("SELECT s.key FROM listing l JOIN source s ON s.id = l.source_id WHERE l.is_primary = 1").get()).toEqual({
    key: "communitie",
  });
  expect(organiserOf(db, "Board games a")).toMatchObject({ name: "Board Room Club" });
  db.close();

  const both = memoryDb();
  await runSync({ db: both, now: NOW, fetchedBySource: { communitie: listing("The Primary Club"), district: listing("Board Room Club") } });
  expect(organiserOf(both, "Board games a")).toMatchObject({ name: "The Primary Club" });
  both.close();
});

test("a listing that splits off into its own event takes its host with it, and the event it leaves stays hostless", async () => {
  const db = memoryDb();
  // Two sources list one show and neither names a host.
  await runSync({ db, now: NOW, fetchedBySource: { communitie: [hosted("a", null)], district: [hosted("a", null)] } });
  expect(db.query("SELECT COUNT(*) AS n FROM event").get()).toEqual({ n: 1 });

  // District's record was another show at that venue all along, and now says so.
  const other = hosted("a", "Clay House");
  other.occurrences[0]!.title = "Pottery evening b";
  await runSync({ db, now: NOW, fetchedBySource: { communitie: [hosted("a", null)], district: [other] } });
  expect(organiserOf(db, "Pottery evening b")).toMatchObject({ name: "Clay House" });
  expect(organiserOf(db, "Board games a")).toBeNull();
  db.close();
});

test("an event in a series has that series' organiser", () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Saturday games", startsAt: STARTS, venueId, at: AT });
  const host = resolveOrganiserId(db, "Board Room Club", AT)!;
  const otherHost = resolveOrganiserId(db, "Dice Club", AT)!;
  const series = createSeries(
    db,
    { organiserId: host, title: "Saturday games", ruleText: "every Saturday, 4 pm", defaultVenueId: null },
    AT,
  )!;

  expect(attachEvent(db, "e1", { organiserId: otherHost, seriesId: series, newcomerNote: null }, AT)).toEqual({
    ok: false,
    error: "no_series",
  });
  expect(attachEvent(db, "e1", { organiserId: null, seriesId: series, newcomerNote: null }, AT)).toEqual({ ok: true });
  expect(db.query("SELECT organiser_id, series_id FROM event WHERE id = 'e1'").get()).toEqual({ organiser_id: host, series_id: series });
  // The database refuses the mismatch too.
  expect(() => db.query("UPDATE event SET organiser_id = ? WHERE id = 'e1'").run(otherHost)).toThrow("FOREIGN KEY");
  expect(() => db.query("UPDATE event SET organiser_id = NULL WHERE id = 'e1'").run()).toThrow("CHECK");
  db.close();
});

test("the event page shows the host's newcomer details, and the event's own note overrides the host's", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Saturday games", startsAt: STARTS, venueId, organiser: "Board Room Club", at: AT });
  putEvent(db, { id: "e2", title: "Sunday games", startsAt: STARTS, venueId, organiser: "Board Room Club", at: AT });
  const host = resolveOrganiserId(db, "Board Room Club", AT)!;
  updateOrganiserAction(
    db,
    host,
    {
      newcomerNote: "Ask for Priya at the door.",
      skillLevel: "beginner",
      whatToBring: "Nothing",
      typicalSize: "small",
      languages: ["English", "Telugu"],
      instagram: "@boardroom",
    },
    NOW(),
  );
  setEventHostAction(db, "e2", { organiserId: host, seriesId: null, newcomerNote: "This date is a tournament." }, NOW());
  const get = (path: string) => siteResponse(db, new Request(`http://localhost${path}`), NOW).text();

  const first = await get("/e/e1");
  expect(first).toContain("Ask for Priya at the door.");
  expect(first).toContain("Beginner friendly");
  expect(first).toContain("English, Telugu");
  expect(first).toContain('href="/o/board-room-club"');
  expect(first).toContain('"organizer":{"@type":"Organization","name":"Board Room Club"');

  const second = await get("/e/e2");
  expect(second).toContain("This date is a tournament.");
  expect(second).not.toContain("Ask for Priya at the door.");
  db.close();
});

test("the organiser page lists its upcoming listed events, and a host with none listed has no page", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Saturday games", startsAt: STARTS, venueId, organiser: "Board Room Club", at: AT });
  putEvent(db, { id: "e2", title: "Hidden games", startsAt: STARTS, venueId: null, organiser: "Ghost Host", at: AT });
  const get = (path: string) => siteResponse(db, new Request(`http://localhost${path}`), NOW);

  const page = await get("/o/board-room-club");
  expect(page.status).toBe(200);
  const html = await page.text();
  expect(html).toContain("<h1>Board Room Club</h1>");
  expect(html).toContain('href="/e/e1"');
  expect((await get("/o/ghost-host")).status).toBe(404);
  expect((await get("/o/nobody")).status).toBe(404);
  db.close();
});

test("the host page's website link says it came from us, the Instagram link and the JSON do not", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Saturday games", startsAt: STARTS, venueId, organiser: "Board Room Club", at: AT });
  const host = resolveOrganiserId(db, "Board Room Club", AT)!;
  updateOrganiserAction(db, host, { website: "https://boardroom.example/visit?a=1", instagram: "@boardroom" }, NOW());
  const get = (path: string) => siteResponse(db, new Request(`http://localhost${path}`), NOW).text();
  const page = await get("/o/board-room-club");
  expect(page).toContain('href="https://boardroom.example/visit?a=1&amp;utm_source=turnout&amp;utm_medium=referral"');
  expect(page).toContain('href="https://www.instagram.com/boardroom/"');
  expect(await get(`/api/organisers/${host}`)).toContain('"website": "https://boardroom.example/visit?a=1"');
  db.close();
});

test("an organiser's contact never reaches a public page or the public API", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Saturday games", startsAt: STARTS, venueId, organiser: "Board Room Club", at: AT });
  const host = resolveOrganiserId(db, "Board Room Club", AT)!;
  const phone = indianMobile();
  db.query(
    "INSERT INTO organiser_contact (id, organiser_id, contact_name, phone, email, created_at) VALUES ('c1', ?, 'Contact Person', ?, 'host@example.test', ?)",
  ).run(host, phone, AT);
  for (const path of [
    "/e/e1",
    "/o/board-room-club",
    "/api/events",
    "/api/events/e1",
    `/api/organisers/${host}`,
    "/",
    "/events.ics",
    "/sitemap.xml",
  ]) {
    const body = await siteResponse(db, new Request(`http://localhost${path}`), NOW).text();
    expect(body).not.toContain(phone.slice(3));
    expect(body).not.toContain("host@example.test");
    expect(body).not.toContain("Contact Person");
  }
  db.close();
});

test("the admin refuses a website that is not http(s) and a taken slug", () => {
  const db = memoryDb();
  const { id } = createOrganiserAction(db, { name: "Board Room Club" }, NOW());
  expect(() => updateOrganiserAction(db, id, { website: "javascript:alert(1)" }, NOW())).toThrow("http or https");
  expect(() => createOrganiserAction(db, { name: "Board room club" }, NOW())).toThrow("taken");
  expect(() => updateOrganiserAction(db, id, { unknown: 1 }, NOW())).toThrow();
  db.close();
});

/** A host with newcomer details, a series with two dates, a date outside the series and another host's event. */
function guideWorld() {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Saturday games", startsAt: STARTS, venueId, organiser: "Board Room Club", at: AT });
  putEvent(db, {
    id: "e2",
    title: "Saturday games again",
    startsAt: "2026-09-19T13:30:00.000Z",
    venueId,
    organiser: "Board Room Club",
    at: AT,
  });
  putEvent(db, { id: "e3", title: "Late tournament", startsAt: "2027-06-30T13:30:00.000Z", venueId, organiser: "Board Room Club", at: AT });
  putEvent(db, { id: "e4", title: "Pottery evening", startsAt: STARTS, venueId, organiser: "Clay Studio", at: AT });
  putEvent(db, { id: "e5", title: "Open mic", startsAt: STARTS, venueId, organiser: null, at: AT });
  const host = resolveOrganiserId(db, "Board Room Club", AT)!;
  updateOrganiserAction(
    db,
    host,
    { newcomerNote: "Ask for the host at the door.", skillLevel: "beginner", typicalSize: "small", languages: ["English", "Telugu"] },
    NOW(),
  );
  const series = createSeries(
    db,
    { organiserId: host, title: "Saturday games", ruleText: "Every Saturday, 7 pm", defaultVenueId: null },
    AT,
  )!;
  for (const id of ["e1", "e2"]) attachEvent(db, id, { organiserId: host, seriesId: series, newcomerNote: null }, AT);
  db.query("INSERT INTO event_tag (event_id, tag_id) VALUES ('e1', 'skill:beginner'), ('e1', 'activity:board-games')").run();
  const get = (path: string) => siteResponse(db, new Request(`http://localhost${path}`), NOW);
  return { db, host, series, get, venueId: venueId! }; // a named venue always resolves
}

test("/api/events items name their host, and filter by host and by date range", async () => {
  const { db, host, get } = guideWorld();
  const list = async (query: string) => eventListResponseSchema.parse(await (await get(`/api/events?${query}`)).json()).events;
  const all = await list("");
  const e1 = all.find((e) => e.id === "e1");
  expect(e1?.organiser).toEqual({ id: host, name: "Board Room Club" });
  expect(e1?.tags).toEqual(["activity:board-games", "skill:beginner"]);
  expect(all.find((e) => e.id === "e5")?.organiser).toBeNull();
  // All of a host's dates are in, however late, on its page too.
  expect((await list(`organiser=${host}`)).map((e) => e.id)).toEqual(["e1", "e2", "e3"]);
  expect(await (await get("/o/board-room-club")).text()).toContain("Late tournament");
  expect((await list(`organiser=${host}&from=2026-09-19&to=2026-09-19`)).map((e) => e.id)).toEqual(["e2"]);
  expect((await list("from=2026-09-12&to=2026-09-12")).map((e) => e.id).sort()).toEqual(["e1", "e4", "e5"]);
  expect(await list("organiser=nobody")).toEqual([]);
  expect((await get("/api/events?organiser=bad%20id")).status).toBe(400);
  db.close();
});

test("/api/events/:id adds the host's links, the series and the newcomer block", async () => {
  const { db, host, series, get } = guideWorld();
  const detail = eventDetailSchema.parse(await (await get("/api/events/e1")).json());
  expect(detail.organiser).toEqual({ id: host, slug: "board-room-club", name: "Board Room Club", instagram: null, website: null });
  expect(detail.series).toEqual({ id: series, repeats: "Every Saturday, 7 pm" });
  expect(detail.newcomer).toEqual({
    note: "Ask for the host at the door.",
    skill_level: "beginner",
    what_to_bring: null,
    typical_size: "small",
    languages: ["English", "Telugu"],
    food: null,
    alcohol: null,
    taking_part: null,
    find_us: null,
  });
  const bare = eventDetailSchema.parse(await (await get("/api/events/e5")).json());
  expect(bare).toMatchObject({ organiser: null, series: null, tags: ["activity:open-mic"] });
  expect(bare.newcomer).toEqual({
    note: null,
    skill_level: null,
    what_to_bring: null,
    typical_size: null,
    languages: [],
    food: null,
    alcohol: null,
    taking_part: null,
    find_us: null,
  });
  db.close();
});

test("/api/organisers/:id is a listed host's page as JSON, with its active series and rating; anything else is a 404", async () => {
  const { db, host, series, get } = guideWorld();
  const response = await get(`/api/organisers/${host}`);
  expect(response.status).toBe(200);
  const page = organiserDetailSchema.parse(await response.json());
  expect(page).toMatchObject({ id: host, slug: "board-room-club", name: "Board Room Club", url: "http://localhost/o/board-room-club" });
  expect(page.newcomer.skill_level).toBe("beginner");
  expect(page.series).toEqual([{ id: series, repeats: "Every Saturday, 7 pm" }]);
  expect(page.rating).toEqual({ count: 0, averageRating: null, newcomerFriendly: { yes: 0, somewhat: 0, no: 0 }, welcomed: 0 });
  db.query("UPDATE series SET state = 'ended'").run();
  expect(organiserDetailSchema.parse(await (await get(`/api/organisers/${host}`)).json()).series).toEqual([]);
  // A host with no listed event has no page, like the site's.
  putEvent(db, { id: "e9", title: "Hidden", startsAt: STARTS, venueId: null, organiser: "Ghost Host", at: AT });
  expect((await get(`/api/organisers/${resolveOrganiserId(db, "Ghost Host", AT)}`)).status).toBe(404);
  expect((await get("/api/organisers/nobody")).status).toBe(404);
  db.close();
});

const LINE = "The long table by the yellow lamp. Ask for board games.";
const DAY = 86_400_000;

test("food, drinks and taking part reach the event and the host's page, as JSON and as text, and only what was answered shows", async () => {
  const { db, host, get, venueId } = guideWorld();
  updateOrganiserAction(db, host, { food: "veg_only", alcohol: "none", takingPart: "watch_ok", findUs: { line: LINE, venueId } }, NOW());
  const event = eventDetailSchema.parse(await (await get("/api/events/e1")).json()).newcomer;
  expect(event).toMatchObject({ food: "veg_only", alcohol: "none", taking_part: "watch_ok", find_us: LINE });
  const page = organiserDetailSchema.parse(await (await get(`/api/organisers/${host}`)).json()).newcomer;
  expect(page).toMatchObject({ food: "veg_only", alcohol: "none", taking_part: "watch_ok" });
  expect(page).not.toHaveProperty("find_us");

  const [eventHtml, hostHtml] = await Promise.all(["/e/e1", "/o/board-room-club"].map(async (path) => (await get(path)).text()));
  for (const html of [eventHtml, hostHtml]) {
    for (const words of ["Vegetarian only", "No alcohol", "You can just watch"]) expect(html).toContain(words);
  }
  expect(eventHtml).toContain(LINE);
  expect(hostHtml).not.toContain(LINE);
  const bare = await (await get("/e/e4")).text();
  for (const label of ["Food", "Drinks", "Taking part", "How to find them"]) expect(bare).not.toContain(`<dt>${label}</dt>`);
  db.close();
});

test("the event's own line wins over its host's, ends with the event, and goes when a sync moves the event to another venue", async () => {
  const { db, host, get, venueId } = guideWorld();
  const line = async (id: string) => eventDetailSchema.parse(await (await get(`/api/events/${id}`)).json()).newcomer.find_us;
  updateOrganiserAction(db, host, { findUs: { line: LINE, venueId } }, NOW());
  const attach = { organiserId: host, seriesId: null, newcomerNote: null };
  setEventHostAction(db, "e1", { ...attach, findUs: " Upstairs,\n next to the bar " }, NOW());
  expect([await line("e1"), await line("e2")]).toEqual(["Upstairs, next to the bar", LINE]);
  // A caller that does not send the line leaves it.
  setEventHostAction(db, "e1", attach, NOW());
  expect(await line("e1")).toBe("Upstairs, next to the bar");
  const later = await siteResponse(db, new Request("http://localhost/e/e1"), () => new Date("2026-09-20T12:00:00.000Z")).text();
  expect(later).toContain("This event is over.");
  expect(later).not.toContain("How to find them");
  setEventHostAction(db, "e1", { ...attach, findUs: null }, NOW());
  expect(await line("e1")).toBe(LINE);
  db.close();
});

test("when a sync moves an event, neither its own line nor its host's follows it to another place, and another spelling is no move", async () => {
  const synced = memoryDb();
  const sync = (venue: string) => {
    const listing = hosted("a", "Board Room Club");
    listing.occurrences[0]!.venueName = venue; // hosted() gives one occurrence
    return runSync({ db: synced, now: NOW, fetchedBySource: { communitie: [listing] } });
  };
  const row = () => synced.query("SELECT id, venue_id AS venueId, organiser_id AS host FROM event").get() as Record<string, string>;
  const shown = () => loadNewcomerDetails(synced, row().id!, NOW()).findUs; // the event is there after the first sync
  await sync("Phoenix Arena");
  const usual = row().venueId!;
  updateOrganiserAction(synced, row().host!, { findUs: { line: LINE, venueId: usual } }, NOW());
  expect(shown()).toBe(LINE);
  synced.query("UPDATE event SET find_us = 'Upstairs', title = 'Old title'").run();
  await sync("Phoenix Arena");
  expect(shown()).toBe("Upstairs");
  await sync("Phoenix Arena, Gachibowli");
  expect(row().venueId).not.toBe(usual);
  expect(shown()).toBe("Upstairs");
  await sync("Lamakaan");
  expect(shown()).toBeNull();
  // Back at the usual place, the host's line is right again and the one for that date is not.
  await sync("Phoenix Arena, Gachibowli");
  expect(shown()).toBe(LINE);
  synced.close();
});

test("a host's line is hidden 60 days after it was last checked, and only a new line or 'Still right' brings it back", async () => {
  const { db, host, venueId } = guideWorld();
  const after = (days: number) => new Date(NOW().getTime() + days * DAY);
  // e3 is months away, so it is still to come on each of these days.
  const line = async (now: Date) =>
    eventDetailSchema.parse(await siteResponse(db, new Request("http://localhost/api/events/e3"), () => now).json()).newcomer.find_us;
  const stale = (now: Date) => listOrganisers(db, now).organisers.find((o) => o.id === host)?.findUsStale;
  expect(() => confirmFindUsAction(db, host, NOW())).toThrow("no line");
  updateOrganiserAction(db, host, { findUs: { line: LINE, venueId } }, NOW());
  expect([await line(after(60)), stale(after(60))]).toEqual([LINE, false]);
  expect([await line(after(61)), stale(after(61))]).toEqual([null, true]);

  // The form sends every field. Saving another one does not vouch for the line.
  updateOrganiserAction(db, host, { website: "https://example.test", findUs: { line: LINE, venueId } }, after(61));
  expect([await line(after(61)), stale(after(61))]).toEqual([null, true]);
  confirmFindUsAction(db, host, after(61));
  expect([await line(after(121)), await line(after(122))]).toEqual([LINE, null]);
  updateOrganiserAction(db, host, { findUs: { line: "The blue door", venueId } }, after(122));
  expect(await line(after(122))).toBe("The blue door");
  updateOrganiserAction(db, host, { findUs: null }, after(122));
  expect(db.query("SELECT find_us, find_us_checked_at, find_us_venue_id FROM organiser WHERE id = ?").get(host)).toEqual({
    find_us: null,
    find_us_checked_at: null,
    find_us_venue_id: null,
  });
  expect(stale(after(400))).toBe(false);
  // The event's own line needs no check.
  setEventHostAction(db, "e3", { organiserId: host, seriesId: null, newcomerNote: null, findUs: "Gate 2" }, NOW());
  expect(await line(after(122))).toBe("Gate 2");
  db.close();
});

test("the line takes no phone number, no email address and no more than 120 characters", () => {
  const { db, host, venueId } = guideWorld();
  const save = (findUs: string) => () => updateOrganiserAction(db, host, { findUs: { line: findUs, venueId } }, NOW());
  const digits = indianMobile().slice(-10);
  for (const line of [`Call ${digits}`, `Call ${digits.slice(0, 5)} ${digits.slice(5)}`, "Write to host@example.test"]) {
    expect(save(line)).toThrow("leave out phone numbers and email addresses");
    expect(() => setEventHostAction(db, "e1", { organiserId: host, seriesId: null, newcomerNote: null, findUs: line }, NOW())).toThrow(
      "leave out",
    );
  }
  expect(save("x".repeat(121))).toThrow();
  expect(save("Table 12, floor 3, from 7:30 pm")).not.toThrow();
  db.close();
});

test("the questions for a host ask all four things and the note, and leave the answers to them", () => {
  const text = hostQuestions("Board Room Club");
  expect(text).toStartWith("Hi Board Room Club!");
  for (const asked of ["vegetarian", "alcohol", "just watch", "find you", "comes alone"]) expect(text).toContain(asked);
  expect(text).not.toMatch(/\u2014|\bpure\b|\bclean\b/i);
});

test("a host's line needs a place we know, and the form offers the places their events are at", () => {
  const { db, host, venueId } = guideWorld();
  const save = (findUs: unknown) => () => updateOrganiserAction(db, host, { findUs }, NOW());
  expect(save({ line: LINE, venueId: "nowhere" })).toThrow("no such venue");
  expect(save({ line: LINE })).toThrow();
  expect(save({ line: " ", venueId })).toThrow("write the line");
  expect(save(LINE)).toThrow();
  const row = () => listOrganisers(db, NOW()).organisers.find((o) => o.id === host);
  expect(row()?.places).toMatchObject([{ value: venueId, label: "Phoenix Arena" }]);
  expect(row()?.findUsVenueId).toBeNull();
  save({ line: LINE, venueId })();
  expect(row()).toMatchObject({ findUs: LINE, findUsVenueId: venueId });
  db.close();
});

test("the admin form's 'Not asked yet' is no answer a host can give, or 'No food' could not be saved", () => {
  const db = memoryDb();
  const { skillLevels, typicalSizes, foods, alcohols, takingParts } = listOrganisers(db, NOW());
  const answers = [skillLevels, typicalSizes, foods, alcohols, takingParts].flat().map((option): string => option.value);
  expect(answers).toContain("none");
  expect(answers).not.toContain(NONE);
  db.close();
});
