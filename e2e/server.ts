/** Fixture servers for the browser tests: a seeded SQLite file behind the real site handler, on E2E_PORT. */
import { Database } from "bun:sqlite";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { HOST_POST_PATH } from "@turnout/contract/hostPost";
import { seedPlaces } from "../scripts/seed-staging.js";
import { startAdmin } from "../src/admin/start.js";
import { createAppContext, hostPostResponse } from "../src/app-api/index.js";
import { createEdition, saveEdition, setEditionState } from "../src/catalog/edition.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { migrate } from "../src/migrate.js";
import { diskStore } from "../src/utils/objectStore.js";
import { openDb } from "../src/utils/openDb.js";
import { istCalendarDate } from "../src/utils/time.js";
import { appLinksFromEnv } from "../src/web/appLinks.js";
import { hostPostPage, siteResponse } from "../src/web/index.js";
import { buildMapAssets } from "../src/web/map/assets.js";
import { PLACE_PHOTO_PATH, placePhotoResponse } from "../src/web/placePhoto.js";

/** Saturday 11:30 in Hyderabad; the page and the API both read this clock. */
export const NOW = new Date("2026-10-10T06:00:00Z");
/** Where fixture covers live; the browser tests answer these requests themselves, so nothing leaves the machine. */
export const IMAGE_HOST = "https://img.example.test";
/** The go host the fixture site links "Go with a group" to. */
export const GO_HOST = "go.example.test";
/** The point the tests report as the reader's location. */
export const ORIGIN = { latitude: 17.4126, longitude: 78.4482 };

/** Venues at about 1, 3, 6 and 12 km from ORIGIN, each with two or three events. */
const VENUES = [
  {
    name: "Near Hall",
    lat: 17.4216,
    lng: 78.4482,
    events: [
      ["Jazz night", "music", 30],
      ["Open mic", "comedy", 54],
    ],
  },
  {
    name: "Mid Cafe",
    lat: 17.4396,
    lng: 78.4482,
    events: [
      ["Stand up special", "comedy", 28],
      ["Poetry slam", "theatre", 52],
      ["Free jam", "music", 76],
    ],
  },
  {
    name: "Far Arena",
    lat: 17.4666,
    lng: 78.4482,
    events: [
      ["Rock gig", "music", 32],
      ["Derby", "sports", 56],
    ],
  },
  {
    name: "Edge Club",
    lat: 17.5206,
    lng: 78.4482,
    events: [
      ["Late set", "nightlife", 34],
      ["Laugh riot", "comedy", 58],
    ],
  },
  // Two venues a few metres apart: their labels overlap once the map is zoomed in, so one of them has to be hidden.
  { name: "Twin Hall", lat: 17.38, lng: 78.4, events: [["Twin one, an evening with a very long title", "music", 36]] },
  { name: "Twin Lounge", lat: 17.38, lng: 78.4014, events: [["Twin two, another long title for the neighbour", "comedy", 37]] },
  // No point of its own: only its area is known, so it is listed and counted but has no marker (DESIGN.md, Approximate venue).
  { name: "Rough Cafe", area: "gachibowli", events: [["Open air film", "film", 40]] },
] as const;

/** Writes the fixture events, hours ahead of `now`. The browser tests pin `now` to NOW; `e2e/mobile-server.ts` passes the real clock so the events are upcoming. */
export function seed(file: string, now: Date = NOW): void {
  const hours = (h: number) => new Date(now.getTime() + h * 3_600_000).toISOString();
  const db = new Database(file, { create: true, strict: true });
  migrate(db);
  let n = 0;
  for (const v of VENUES) {
    const venueId = resolveVenueId(
      db,
      "lat" in v ? { name: v.name, area: "other", latitude: v.lat, longitude: v.lng } : { name: v.name, area: v.area },
    )!;
    for (const [title, category, h] of v.events) {
      n += 1;
      putEvent(db, {
        id: `e${n}`,
        title,
        startsAt: hours(h),
        venueId,
        venueName: v.name,
        category,
        isFree: n % 3 === 0,
        priceMin: n % 3 === 1 ? 499 : null,
        url: "https://example.com/e",
        imageUrl: n === 1 ? `${IMAGE_HOST}/landscape.svg` : n === 4 ? `${IMAGE_HOST}/portrait.svg` : null,
        organiser: n === 2 ? "Laugh Club" : null,
        at: hours(0),
      });
    }
  }
  seedPicks(db, now);
  db.close();
}

/** One published weekly edition with made-up lines: events 1, 3, 4, 2 and 6, from about 28 to 54 hours away. */
function seedPicks(db: Database, now: Date): void {
  const at = now.toISOString();
  const days = { firstDay: istCalendarDate(now), lastDay: istCalendarDate(new Date(now.getTime() + 60 * 3_600_000)) };
  // Invariant: a given slug is always enough for an id.
  const id = createEdition(db, { slug: "fixture-picks", kind: "weekly", title: null, ...days }, at) as string;
  const lines = [
    ["e1", "Made-up line: seats face the band, so coming alone looks like coming to listen."],
    ["e3", "Made-up line: one act, rows of chairs, done in ninety minutes."],
    ["e4", "Made-up line: anyone can read, and most people only listen."],
    ["e2", "Made-up line: short sets, with a break after each to look around."],
    ["e6", "Made-up line: standing only, so there is no table to fill."],
  ] as const;
  const items = lines.map(([eventId, line]) => ({ eventId, line }));
  saveEdition(db, id, { title: null, intro: "A made-up edition over the fixture events.", ...days, items }, at);
  setEditionState(db, id, "published", at);
}

if (import.meta.main) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "hydsocial-e2e-"));
  const file = path.join(dir, "fixture.sqlite");
  seed(file);
  const store = diskStore({ dir: path.join(dir, "files"), link: () => "" });
  const filled = new Database(file, { strict: true });
  await seedPlaces(filled, store, NOW);
  filled.close();
  await buildMapAssets();
  const db = new Database(file, { readonly: true, strict: true });
  // The one writer beside the admin: what a host sends from the site.
  const writer = openDb(file);
  const app = await createAppContext({ db: writer, env: { TURNOUT_ENV: "test" }, now: () => NOW, store });
  // A go host and a contact address, so the event page shows its "Go with a group" link and the fallback page its testing line.
  const options = { appLinks: appLinksFromEnv({ APP_LINKS_HOST: GO_HOST }), supportEmail: "support@example.test" };
  const server = Bun.serve({
    port: Number(process.env.E2E_PORT),
    fetch: (request) => {
      const { pathname } = new URL(request.url);
      if (pathname.startsWith(PLACE_PHOTO_PATH)) return placePhotoResponse(store, request);
      if (pathname.startsWith(HOST_POST_PATH))
        return hostPostResponse(app, request, "127.0.0.1", (view, status) => hostPostPage(db, request, view, status, () => NOW, null));
      return siteResponse(db, request, () => NOW, options);
    },
  });
  // The admin console on the same file, for the theme and screenshot specs.
  const admin = startAdmin({
    dbPath: file,
    port: Number(process.env.E2E_ADMIN_PORT),
    env: { FILES_DIR: path.join(dir, "files"), SITE_URL: "https://turnout.example.test" },
  });
  const stop = () => {
    server.stop(true);
    admin.server.stop(true);
    db.close();
    writer.close();
    fs.rmSync(dir, { recursive: true, force: true });
    process.exit(0);
  };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
  console.log(`e2e fixture on http://localhost:${server.port}, admin on http://127.0.0.1:${admin.server.port}`);
}
