import type { Database } from "bun:sqlite";
import { beforeEach, describe, expect, test } from "bun:test";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mixPlaces, PLACES_MIN, placeDetailSchema, placesSchema } from "@turnout/contract/places";
import { listPlaces } from "../src/admin/cityPlaces.js";
import { apiResponse } from "../src/admin/server.js";
import { allPlaces, importedPlace } from "../src/catalog/cityPlace.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { commonsPhotoUrls, importPlaces, placesFileSchema } from "../src/ingestion/placesImport.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import type { FetchLike } from "../src/utils/http.js";
import { diskStore, memoryStore, type ObjectStore, s3Store } from "../src/utils/objectStore.js";
import { siteResponse } from "../src/web/index.js";
import { placePhotoResponse } from "../src/web/placePhoto.js";
import FIXTURE from "./fixtures/places.json";
import { memoryDb } from "./helpers.js";
import { makePng } from "./imageFixtures.js";

const NOW = new Date("2026-12-28T06:00:00.000Z");
const FILE = FIXTURE.slice(0, 3);
const LAKE = "seed-lantern-lake";
const newStore = () => memoryStore({ now: () => NOW, link: (key) => key });

const png = (width: number, height: number) => new Uint8Array(makePng(width, height));

let db: Database;
let store: ObjectStore;
beforeEach(() => {
  db = memoryDb();
  store = newStore();
});

/** Wikimedia, as a function of the address. */
function commons(answer: (url: string) => Response = () => new Response(png(1500, 1000))) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetchImpl: FetchLike = async (url, init) => {
    calls.push({ url, init });
    return answer(url);
  };
  return { calls, fetchImpl };
}

async function run(content: unknown = FILE, fetchImpl: FetchLike = commons().fetchImpl) {
  const lines: string[] = [];
  const result = await importPlaces({ db, store, content, now: () => NOW, log: (line) => lines.push(line), fetchImpl, waitMs: 0 });
  return { ...result, lines };
}

const admin = (method: string, address: string, body?: unknown) =>
  apiResponse(
    { read: db, write: db, files: { store }, agentRunsDir: "/nonexistent", now: () => NOW, startRun: () => ({ runId: "r", logPath: "x" }) },
    new Request(`http://127.0.0.1:3001${address}`, {
      method,
      ...(body === undefined ? {} : { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    }),
  );
const site = (address: string, now = NOW) => siteResponse(db, new Request(`http://localhost${address}`), () => now);
const place = (slug: string) => {
  const found = listPlaces(db, NOW).places.find((entry) => entry.slug === slug);
  if (!found) throw new Error(`no ${slug}`);
  return found;
};
const form = (slug: string, change: object = {}) => {
  const { name, kind, area, lat, lng, pointSource, line, alone, headsUp, officialUrl } = place(slug);
  const text = { line: line ?? "", alone: alone ?? "", headsUp: headsUp ?? "", officialUrl: officialUrl ?? "" };
  return { name, kind, area, lat, lng, pointSource, ...text, checkedAt: "2026-12-28", ...change };
};
async function publish(slug: string) {
  const { id } = place(slug);
  expect((await admin("PUT", `/api/places/${id}`, form(slug))).status).toBe(200);
  expect((await admin("POST", `/api/places/${id}/publish`)).status).toBe(200);
}
const actions = () =>
  (db.query("SELECT action FROM operator_action WHERE subject_kind = 'place' ORDER BY id").all() as { action: string }[]).map(
    (row) => row.action,
  );

describe("the import", () => {
  test("makes drafts with a small JPEG and its credit", async () => {
    expect(await run()).toMatchObject({ created: 3, updated: 0, skipped: 0, withoutPhoto: 0 });
    const lake = place(LAKE);
    expect(lake).toMatchObject({
      name: "Seed Lantern Lake",
      state: "draft",
      wikidataId: "Q99999999901",
      checkedAt: null,
      editedAt: null,
      photo: { width: 1280, height: 853, author: "A Made-up Photographer", licence: "CC BY-SA 4.0" },
    });
    expect(lake.photo?.key).toMatch(/^places\/seed-lantern-lake-[0-9a-f]{16}\.jpg$/);
    expect((await store.get(lake.photo?.key ?? ""))?.bytes.slice(0, 2)).toEqual(new Uint8Array([0xff, 0xd8]));
    expect(place("seed-button-museum")).toMatchObject({ headsUp: null, officialUrl: null });
  });

  test("asks Wikimedia alone, with no redirects, and falls back to the original when the width is not there", async () => {
    const wiki = commons((url) => (url.includes("/thumb/") ? new Response(null, { status: 404 }) : new Response(png(300, 200))));
    await run(FILE.slice(0, 1), wiki.fetchImpl);
    expect(wiki.calls.map((call) => call.url)).toEqual(commonsPhotoUrls("Seed_Lantern_Lake.jpg"));
    for (const { url, init } of wiki.calls) {
      expect(new URL(url).origin).toBe("https://upload.wikimedia.org");
      expect(init.redirect).toBe("error");
    }
    // The folders are the start of the MD5 of the name, as Commons has them.
    expect(commonsPhotoUrls("File:Example.jpg")[1]).toBe("https://upload.wikimedia.org/wikipedia/commons/a/a9/Example.jpg");
    expect(place(LAKE).photo).toMatchObject({ width: 300, height: 200 });
  });

  test("running it again changes nothing and fetches nothing", async () => {
    await run();
    const before = allPlaces(db);
    const wiki = commons();
    expect(await run(FILE, wiki.fetchImpl)).toMatchObject({ created: 0, updated: 3, skipped: 0 });
    expect(wiki.calls).toEqual([]);
    expect(allPlaces(db)).toEqual(before);
  });

  test("a new photo in the file takes the old one's place in the store", async () => {
    await run();
    const old = place(LAKE).photo?.key ?? "";
    const [lake, ...rest] = FILE;
    const photo = { ...FIXTURE[0]?.photo, commons_file: "Other.jpg", file_page: "https://commons.wikimedia.org/wiki/File:Other.jpg" };
    await run([{ ...lake, photo }, ...rest], commons(() => new Response(png(600, 400))).fetchImpl);
    expect(place(LAKE).photo).toMatchObject({ width: 600, sourceUrl: photo.file_page });
    expect(await store.get(old)).toBeNull();
    expect(await store.list("places/")).toHaveLength(3);
  });

  test("a published place gets a photo back that went with a lost disk, and nothing else of it changes", async () => {
    await run();
    await publish(LAKE);
    const before = place(LAKE);
    await store.delete(before.photo?.key ?? "");
    const wiki = commons();
    await run(
      FILE.map((item) => ({ ...item, line: "Another line." })),
      wiki.fetchImpl,
    );
    expect(wiki.calls).toHaveLength(1);
    expect(place(LAKE)).toMatchObject({ line: before.line, state: "published", photo: { sourceUrl: before.photo?.sourceUrl } });
    expect(await store.get(place(LAKE).photo?.key ?? "")).not.toBeNull();
  });

  test("leaves what the operator saved or published, and says so", async () => {
    await run();
    await admin("PUT", `/api/places/${place("seed-button-museum").id}`, form("seed-button-museum", { line: "The operator's line." }));
    await publish(LAKE);
    const result = await run(FILE.map((item) => ({ ...item, line: "Another line." })));
    expect(result).toMatchObject({ created: 0, updated: 1, skipped: 2 });
    expect(result.lines).toEqual([
      "Seed Lantern Lake: skipped, the operator has published it",
      "Seed Button Museum: skipped, the operator has edited it",
    ]);
    expect(place("seed-button-museum").line).toBe("The operator's line.");
    expect(place(LAKE).line).toStartWith("Made-up line");
    // Taken back to a draft it is still the operator's.
    await admin("POST", `/api/places/${place(LAKE).id}/unpublish`);
    await run(FILE.map((item) => ({ ...item, line: "Another line." })));
    expect(place(LAKE).line).toStartWith("Made-up line");
  });

  test("a place the operator publishes while the import runs keeps their words", async () => {
    await run();
    const plain = store;
    let first = true;
    store = {
      ...plain,
      get: async (key) => {
        if (first) {
          first = false;
          await admin("PUT", `/api/places/${place(LAKE).id}`, form(LAKE, { line: "The operator's line." }));
          await admin("POST", `/api/places/${place(LAKE).id}/publish`);
        }
        return plain.get(key);
      },
    };
    expect(await run(FILE.map((item) => ({ ...item, line: "Another line." })))).toMatchObject({ updated: 2, skipped: 1 });
    expect(place(LAKE)).toMatchObject({ line: "The operator's line.", state: "published" });
  });

  test("a corrected photo or credit reaches a draft the operator has edited, and a published place once it is unpublished", async () => {
    await run();
    const { id } = place(LAKE);
    await admin("PUT", `/api/places/${id}`, form(LAKE, { line: "Mine." }));
    const withPhoto = (change: object) => [{ ...FILE[0], photo: { ...FIXTURE[0]?.photo, ...change } }];
    const wiki = commons(() => new Response(png(600, 400)));
    await run(withPhoto({ author: "The Right Author" }), wiki.fetchImpl);
    expect(place(LAKE)).toMatchObject({ line: "Mine.", photo: { author: "The Right Author", width: 1280 } });
    expect(wiki.calls).toEqual([]);

    await admin("POST", `/api/places/${id}/publish`);
    const other = withPhoto({ commons_file: "Other.jpg", file_page: "https://commons.wikimedia.org/wiki/File:Other.jpg" });
    const live = place(LAKE);
    expect((await run(other, wiki.fetchImpl)).lines).toContain(
      "Seed Lantern Lake: the file has another photo or credit, unpublish it and import again to take it",
    );
    expect(place(LAKE)).toEqual(live);
    await admin("POST", `/api/places/${id}/unpublish`);
    await run(other, wiki.fetchImpl);
    expect(place(LAKE)).toMatchObject({
      line: "Mine.",
      photo: { width: 600, sourceUrl: "https://commons.wikimedia.org/wiki/File:Other.jpg" },
    });
    expect(await store.get(live.photo?.key ?? "")).toBeNull();
  });

  test.each([
    ["the server says no", () => new Response(null, { status: 429 })],
    ["it is no picture", () => new Response("<html>")],
    ["it is too large", () => new Response(new Uint8Array(15 * 1024 * 1024 + 1))],
  ])("a photo that fails leaves a draft without one, and the next run tries again: %s", async (_why, answer) => {
    const first = await run(FILE.slice(0, 1), commons(answer).fetchImpl);
    expect(first).toMatchObject({ created: 1, withoutPhoto: 1 });
    expect(first.lines[0]).toStartWith("Seed Lantern Lake: no photo, ");
    expect(place(LAKE)).toMatchObject({ photo: null, missing: ["the day it was checked", "a photo"] });
    // Also for a draft the operator has worked on since: its words stay.
    await admin("PUT", `/api/places/${place(LAKE).id}`, form(LAKE, { line: "Mine." }));
    await run(FILE.slice(0, 1));
    expect(place(LAKE)).toMatchObject({ line: "Mine.", missing: [] });
    expect(place(LAKE).photo).not.toBeNull();
  });

  test("Wikimedia is told who asks, gets one more try after a 429, and is left alone after a second", async () => {
    let answers = 0;
    const slow = commons(() =>
      answers++ === 0 ? new Response(null, { status: 429, headers: { "retry-after": "1" } }) : new Response(png(1500, 1000)),
    );
    expect(await run(FILE.slice(0, 1), slow.fetchImpl)).toMatchObject({ created: 1, withoutPhoto: 0 });
    expect(new Headers(slow.calls[0]?.init.headers).get("user-agent")).toContain("contact:");

    const refusing = commons(() => new Response(null, { status: 429 }));
    const result = await run(FILE.slice(1, 4), refusing.fetchImpl);
    expect(result).toMatchObject({ created: 2, withoutPhoto: 2 });
    expect(refusing.calls).toHaveLength(2);
    expect(result.lines[1]).toEndWith("Wikimedia asked us to slow down, run the import again later");
  });

  test("a file with a fault writes nothing", async () => {
    const [lake] = FILE;
    for (const wrong of [
      { ...lake, hours: "9 to 5" },
      { ...lake, line: "x".repeat(141) },
      { ...lake, lat: 12.9, lng: 77.6 },
      { ...lake, area: "atlantis" },
      { ...lake, official_url: "http://example.com" },
      { ...lake, official_url: "https:example.com" },
      { ...lake, photo: { ...FIXTURE[0]?.photo, licence_url: "https:example.com" } },
      { ...lake, photo: { ...FIXTURE[0]?.photo, author: "" } },
    ]) {
      expect(run([FILE[1], wrong])).rejects.toThrow("The file is not right");
    }
    expect(run([lake, lake])).rejects.toThrow("is in the file twice");
    expect(allPlaces(db)).toEqual([]);
  });

  test("two places of one name with their own items are two places", async () => {
    const [lake] = FILE;
    await run([lake]);
    await run([{ ...lake, qid: "Q99999999999" }]);
    expect(allPlaces(db).map((entry) => entry.slug)).toEqual([LAKE, `${LAKE}-2`]);
    expect(importedPlace(db, "Seed Lantern Lake", "Q99999999999")?.slug).toBe(`${LAKE}-2`);
  });
});

describe("the committed places", () => {
  // The words the operator's guide rules out, in what a place says about itself. A name is what the place is called.
  const BANNED = /\b(hidden gems?|must[- ](visit|see)|best|safe(ty|ly|st)?|verified|ID[- ]check(ed)?|KYC)\b/i;
  const root = path.join(import.meta.dir, "..", "content", "places");

  test("hold to the shape and to the copy rules", async () => {
    const files = (await readdir(root)).filter((name) => name.endsWith(".json")).map((name) => path.join(root, name));
    for (const file of [path.join(import.meta.dir, "fixtures", "places.json"), ...files]) {
      for (const { name, line, alone, heads_up } of placesFileSchema.parse(await Bun.file(file).json())) {
        expect({ name, banned: BANNED.exec([line, alone, heads_up].join(" "))?.[0] }).toEqual({ name, banned: undefined });
      }
    }
    expect(BANNED.test("A hidden gem, and safe at night")).toBe(true);
  });

  test("the site's own words hold to them too", async () => {
    for (const file of ["packages/contract/places.ts", "src/web/site/Places.tsx"]) {
      expect(BANNED.exec(await Bun.file(path.join(import.meta.dir, "..", file)).text())?.[0]).toBeUndefined();
    }
  });
});

describe("the table", () => {
  test("a photo has its whole credit, and a published place has what it needs", async () => {
    await run(FILE.slice(0, 1));
    const set = (sql: string) => () => db.query(`UPDATE city_place SET ${sql}`).run();
    expect(set("photo_author = NULL")).toThrow("CHECK");
    expect(set("photo_key = 'photos/member/1.jpg'")).toThrow("CHECK");
    expect(set("state = 'published', published_at = '2026-12-28T06:00:00.000Z'")).toThrow("CHECK");
    expect(set("lat = 12.9")).toThrow("CHECK");
    expect(set("kind = 'pub'")).toThrow("CHECK");
  });
});

describe("the admin", () => {
  test("publishes a checked place, asks to check it again after 180 days, and leaves a trail", async () => {
    await run();
    const { id } = place(LAKE);
    const refused = await admin("POST", `/api/places/${id}/publish`);
    expect([refused.status, await refused.json()]).toEqual([409, { error: "it still needs the day it was checked" }]);
    await publish(LAKE);
    expect(place(LAKE)).toMatchObject({ state: "published", daysSinceChecked: 0, checkAgain: false });
    const later = (days: number) => listPlaces(db, new Date(NOW.getTime() + days * 86_400_000)).places.find((entry) => entry.slug === LAKE);
    expect(later(180)?.checkAgain).toBe(false);
    expect(later(181)).toMatchObject({ checkAgain: true, daysSinceChecked: 181 });
    // A published place keeps what it needs, and is not deleted.
    expect((await admin("PUT", `/api/places/${id}`, form(LAKE, { line: "" }))).status).toBe(409);
    expect((await admin("DELETE", `/api/places/${id}`)).status).toBe(409);
    await admin("POST", `/api/places/${id}/unpublish`);
    const key = place(LAKE).photo?.key ?? "";
    expect((await admin("DELETE", `/api/places/${id}`)).status).toBe(204);
    expect(await store.get(key)).toBeNull();
    expect(actions()).toEqual(["place_save", "place_publish", "place_unpublish", "place_delete"]);
  });

  test("shows the photo of a draft, and refuses a day to come, an unknown field and an unknown place", async () => {
    await run();
    const { id } = place(LAKE);
    const photo = await admin("GET", `/api/places/${id}/photo`);
    expect([photo.status, photo.headers.get("content-type")]).toEqual([200, "image/jpeg"]);
    expect((await admin("PUT", `/api/places/${id}`, form(LAKE, { checkedAt: "2026-12-29" }))).status).toBe(400);
    expect((await admin("PUT", `/api/places/${id}`, form(LAKE, { hours: "9 to 5" }))).status).toBe(400);
    for (const officialUrl of ["https:example.com", "http://example.com", "https://"]) {
      expect((await admin("PUT", `/api/places/${id}`, form(LAKE, { officialUrl }))).status).toBe(400);
    }
    expect((await admin("PUT", `/api/places/${id}`, form(LAKE, { officialUrl: " https://example.com " }))).status).toBe(200);
    expect(place(LAKE).officialUrl).toBe("https://example.com");
    expect((await admin("GET", "/api/places/none/photo")).status).toBe(404);
  });
});

describe("the public places", () => {
  test("only the published ones are there, with their credit and an address from the root", async () => {
    await run();
    expect(placesSchema.parse(await site("/api/places").json())).toEqual({ places: [] });
    await publish(LAKE);
    const { places } = placesSchema.parse(await site("/api/places").json());
    expect(places).toEqual([
      {
        slug: LAKE,
        url: `http://localhost/places/${LAKE}`,
        name: "Seed Lantern Lake",
        kind: "water",
        area: "gachibowli",
        lat: 17.4401,
        lng: 78.3489,
        line: FILE[0]?.line ?? "",
        photo: {
          url: `/place-photos/${place(LAKE).photo?.key.slice("places/".length)}`,
          width: 1280,
          height: 853,
          author: "A Made-up Photographer",
          licence: "CC BY-SA 4.0",
          licence_url: "https://creativecommons.org/licenses/by-sa/4.0/",
          source_url: "https://commons.wikimedia.org/wiki/File:Seed_Lantern_Lake.jpg",
        },
      },
    ]);
    for (const address of ["/api/places/seed-button-museum", "/places/seed-button-museum", "/api/places/none", "/places/none"]) {
      expect(site(address).status).toBe(404);
    }
  });

  test("a place has the events within 1 km in the next 14 days, soonest first, five at most", async () => {
    await run();
    await publish(LAKE);
    const near = resolveVenueId(db, { name: "Near Hall", area: "gachibowli", latitude: 17.443, longitude: 78.351 });
    const far = resolveVenueId(db, { name: "Far Hall", area: "gachibowli", latitude: 17.46, longitude: 78.3489 });
    const add = (id: string, days: number, venueId: string | null) =>
      putEvent(db, {
        id,
        title: `Event ${id}`,
        startsAt: new Date(NOW.getTime() + days * 86_400_000).toISOString(),
        venueId,
        at: "2026-12-01T00:00:00.000Z",
      });
    add("late", 15, near);
    add("over", -1, near);
    add("far", 2, far);
    for (const days of [6, 5, 4, 3, 2, 1]) add(`n${days}`, days, near);
    const detail = placeDetailSchema.parse(await site(`/api/places/${LAKE}`).json());
    expect(detail.nearby.map((event) => event.id)).toEqual(["n1", "n2", "n3", "n4", "n5"]);
    expect(detail).toMatchObject({
      alone: FILE[0]?.alone,
      heads_up: FILE[0]?.heads_up,
      official_url: "https://example.com/lantern-lake",
      point_source: "wikidata",
      checked_at: "2026-12-28",
    });
  });

  test("the order goes round the kinds, then the areas", () => {
    const entry = (kind: "water" | "walk" | "museum", area: string) => ({ kind, area });
    const mixed = mixPlaces([entry("water", "a"), entry("water", "a"), entry("water", "b"), entry("walk", "a"), entry("museum", "c")]);
    expect(mixed.map(({ kind, area }) => `${kind} ${area}`)).toEqual(["water a", "museum c", "walk a", "water b", "water a"]);
  });
});

describe("the site", () => {
  test("a page has its address, its credit and data that invents nothing", async () => {
    await run(FIXTURE);
    await publish("seed-button-museum");
    await publish(LAKE);
    const html = await site("/places/seed-button-museum").text();
    expect(html).toContain('<link rel="canonical" href="/places/seed-button-museum"/>');
    expect(html).toContain('<meta property="og:image" content="http://localhost/place-photos/seed-button-museum-');
    expect(html).toContain('<a href="https://creativecommons.org/licenses/by-sa/4.0/" rel="license noopener noreferrer">CC BY-SA 4.0</a>');
    expect(html).toContain("Cropped and resized.");
    expect(html).toContain("© OpenStreetMap contributors");
    expect(html).toContain("Hours and entry can change. Check before you go.");
    expect(html).not.toContain("Before you go</dt>");
    const data = JSON.parse(/<script type="application\/ld\+json">(.*?)<\/script>/.exec(html)?.[1] ?? "{}");
    expect(data["@type"]).toBe("TouristAttraction");
    expect(Object.keys(data).sort()).toEqual(["@context", "@type", "address", "description", "geo", "image", "name", "url"]);
    const lake = await site(`/places/${LAKE}`).text();
    expect(lake).toContain("Before you go</dt>");
    expect(lake).not.toContain("OpenStreetMap");
    const list = await site("/places").text();
    expect(list).toContain(`href="/places/${LAKE}"`);
    expect(list).toContain('href="/places/seed-button-museum"');
    const map = await site("/sitemap.xml").text();
    expect(map).toContain(`<loc>http://localhost/places/${LAKE}</loc>`);
    expect(map).not.toContain("seed-reading-garden");
  });

  test("every page links to the places from the sixth published one, and none before", async () => {
    await run(FIXTURE);
    const linked = async () => {
      const pages = await Promise.all(["/", "/terms", "/none"].map((address) => site(address).text()));
      return pages.map((html) => html.includes('href="/places"'));
    };
    const slugs = allPlaces(db).map(({ slug }) => slug);
    for (const slug of slugs.slice(0, PLACES_MIN - 1)) await publish(slug);
    expect(await linked()).toEqual([false, false, false]);
    expect(await site("/").text()).toContain("Takedown:");
    await publish(slugs[PLACES_MIN - 1] ?? "");
    expect(await linked()).toEqual([true, true, true]);
  });

  test("with none published the list says so and is not in the sitemap", async () => {
    expect(await site("/places").text()).toContain("There are no places here yet.");
    expect(await site("/sitemap.xml").text()).not.toContain("/places");
  });
});

describe("the photo address", () => {
  const get = (from: ObjectStore, address: string, method = "GET") =>
    placePhotoResponse(from, new Request(`http://localhost${address}`, { method }));

  test("serves a place's photo from disk, to keep for good", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "places-"));
    try {
      store = diskStore({ dir, link: (key) => key });
      await run(FILE.slice(0, 1));
      await publish(LAKE);
      const [first] = placesSchema.parse(await site("/api/places").json()).places;
      const response = await get(store, first?.photo.url ?? "");
      expect(response.status).toBe(200);
      expect(response.headers.get("content-type")).toBe("image/jpeg");
      expect(response.headers.get("cache-control")).toBe("public, max-age=31536000, immutable");
      expect((await response.bytes()).slice(0, 2)).toEqual(new Uint8Array([0xff, 0xd8]));
      expect((await get(store, first?.photo.url ?? "", "POST")).status).toBe(405);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  test("serves it from an S3 bucket, asking for that key alone", async () => {
    const asked: string[] = [];
    const bucket = Bun.serve({
      port: 0,
      fetch(request) {
        asked.push(new URL(request.url).pathname);
        return new Response(request.method === "HEAD" ? null : "jpeg", {
          headers: { "content-type": "image/jpeg", "content-length": "4" },
        });
      },
    });
    try {
      const s3 = s3Store({ bucket: "b", endpoint: bucket.url.origin, accessKeyId: "test", secretAccessKey: "test" }, { ttlSeconds: 60 });
      const response = await get(s3, "/place-photos/lake-0123.jpg");
      expect([response.status, await response.text()]).toEqual([200, "jpeg"]);
      expect(new Set(asked)).toEqual(new Set(["/b/places/lake-0123.jpg"]));
    } finally {
      bucket.stop(true);
    }
  });

  test("reaches nothing else in the store, a member's photo least of all", async () => {
    const reached: string[] = [];
    await store.put("photos/member/secret.jpg", new Uint8Array([1]), "image/jpeg");
    await store.put("places/sub/inner.jpg", new Uint8Array([1]), "image/jpeg");
    const watched: ObjectStore = {
      ...store,
      get: (key) => {
        reached.push(key);
        return store.get(key);
      },
    };
    for (const address of [
      "/place-photos/../photos/member/secret.jpg",
      "/place-photos/..%2Fphotos%2Fmember%2Fsecret.jpg",
      "/place-photos/%2e%2e/photos/member/secret.jpg",
      "/place-photos//photos/member/secret.jpg",
      "/place-photos/photos/member/secret.jpg",
      "/place-photos/sub/inner.jpg",
      "/place-photos/secret.png",
      "/place-photos/",
      "/place-photos/not-there.jpg",
    ]) {
      expect((await get(watched, address)).status).toBe(404);
    }
    expect(reached).toEqual(["places/not-there.jpg"]);
  });
});
