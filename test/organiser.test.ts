import { expect, test } from "bun:test";
import { createOrganiserAction, setEventHostAction, updateOrganiserAction } from "../src/admin/api.js";
import { attachEvent, createSeries, organiserSlug, resolveOrganiserId } from "../src/catalog/organiser.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import type { FetchedItem } from "../src/ingestion/sources/types.js";
import { runSync } from "../src/ingestion/sync.js";
import { siteResponse } from "../src/web/index.js";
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

test("an organiser's contact never reaches a public page or the public API", async () => {
  const db = memoryDb();
  const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
  putEvent(db, { id: "e1", title: "Saturday games", startsAt: STARTS, venueId, organiser: "Board Room Club", at: AT });
  const host = resolveOrganiserId(db, "Board Room Club", AT)!;
  const phone = indianMobile();
  db.query(
    "INSERT INTO organiser_contact (id, organiser_id, contact_name, phone, email, created_at) VALUES ('c1', ?, 'Contact Person', ?, 'host@example.test', ?)",
  ).run(host, phone, AT);
  for (const path of ["/e/e1", "/o/board-room-club", "/api/events", "/api/events/e1", "/", "/events.ics", "/sitemap.xml"]) {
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
