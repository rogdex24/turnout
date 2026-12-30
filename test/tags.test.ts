import { expect, test } from "bun:test";
import { eventListResponseSchema } from "@turnout/contract/events";
import { deriveTags, findTag, TAG_FACETS, TAGS, tagId } from "../src/catalog/tagVocabulary.js";
import type { FetchedItem } from "../src/ingestion/sources/types.js";
import { runSync } from "../src/ingestion/sync.js";
import { siteResponse } from "../src/web/index.js";
import { memoryDb } from "./helpers.js";

const ids = (labels: string[], title: string, tags: string[] = []) => deriveTags(labels, title, tags).map((t) => tagId(t.facet, t.slug));

test("the vocabulary has one row per facet and slug, all in known facets", () => {
  expect(new Set(TAGS.map((t) => tagId(t.facet, t.slug))).size).toBe(TAGS.length);
  for (const tag of TAGS) expect(TAG_FACETS).toContain(tag.facet);
  for (const facet of TAG_FACETS) expect(TAGS.some((t) => t.facet === facet)).toBe(true);
  expect(findTag("skill", "beginner")?.label).toBe("Beginner-friendly");
  expect(findTag("skill", "telugu")).toBeUndefined();
});

test("the title gives every tag it supports, across facets", () => {
  expect(ids([], "Telugu Standup Open Mic for Beginners")).toEqual(["activity:open-mic", "skill:beginner", "language:telugu"]);
  expect(ids([], "Sunrise Trek to Bhongir Fort")).toEqual(["activity:trekking", "setting:outdoor"]);
  expect(ids([], "Women-only Pottery Workshop")).toEqual(["activity:pottery", "audience:women", "access:women-only"]);
  expect(ids([], "Rooftop Karaoke Night (18+)")).toEqual(["activity:karaoke", "setting:rooftop", "access:adults-only"]);
  expect(ids([], "Board Games for Newcomers at a Café")).toEqual(["activity:board-games", "audience:solo-friendly", "setting:cafe"]);
});

test("a trade fair, a job drive and a sale are told apart from a night out", () => {
  const trade = (title: string) => ids([], title).includes("audience:trade");
  for (const title of [
    "India Pharma Global Expo 2027",
    "IndExpo Hyderabad",
    "Hyderabad Franchise &amp; Business Expo",
    "DUBAI PROPERTY SHOW HYDERABAD",
    "Walk-in Drive for Manual Testing Engineers",
    "Grand Sankranti Mysore Silk Saree Sale",
    "Wedding &amp; Festive Special Exhibition",
    "Hyderabad Jewellery, Pearl &amp; Gem Fair 2027",
    "Best Full Stack Java Online Training Institute",
    "Medicall Hyderabad",
    "Cable Net Convergence",
    "KISAN Agri Show Hyderabad",
    "Global Aqua Expo 2027",
    "Plastics, Packaging, Printing Expo",
    "Future Pharma Connect 2027",
    "International Clinical Nutrition Congress",
    "72nd Annual Conference of the Indian Library Association (ILA)",
  ]) {
    expect({ title, trade: trade(title) }).toEqual({ title, trade: true });
  }
  for (const title of [
    "AFTER HOURS - First Sale to Scale",
    "Founders Summit",
    "Art Exhibition: Deccan Light",
    "Tickets on sale: Jazz Night",
    "21st Grand Nursery Mela",
    "Expose: a photo walk",
    "Theatre Workshop",
    "Seoulful Pop Up: K Fest Asia",
    "Grand Food Festival",
    "Comic Con Hyderabad",
    "India's First Student Conference",
    "Developer Conference Hyderabad",
    "Alumni Association Get-together",
  ]) {
    expect({ title, trade: trade(title) }).toEqual({ title, trade: false });
  }
});

test("source labels and tags count, noise labels do not", () => {
  expect(ids(["Yoga", "Hyderabad"], "Sunday Session")).toEqual(["activity:yoga"]);
  expect(ids([], "Sunday Session", ["Quiz,Trivia"])).toEqual(["activity:quiz"]);
  expect(ids(["Other", "India"], "Sunday Session")).toEqual([]);
});

test("words inside other words and near misses do not tag", () => {
  // "ai" inside "Sai", "run" alone, "hindustani" music, "bootcamp", "solo performance".
  expect(ids([], "Sai Baba Bhajans")).toEqual([]);
  expect(ids([], "Hindustani Classical Evening")).toEqual([]);
  expect(ids([], "Fitness Bootcamp")).toEqual([]);
  expect(ids([], "A Solo Performance")).toEqual([]);
  expect(ids([], "Limited run: Hamlet")).toEqual([]);
});

test("styled unicode and HTML entities fold before matching", () => {
  expect(ids([], "\u{1D40F}\u{1D40E}\u{1D413}\u{1D413}\u{1D404}\u{1D411}\u{1D418}")).toEqual(["activity:pottery"]);
  expect(ids([], "Books &amp; Book Club")).toEqual(["activity:book-club"]);
});

const NOW = () => new Date("2026-09-08T12:00:00Z");

function item(id: string, title: string): FetchedItem {
  return {
    id,
    raw: { id },
    occurrences: [
      {
        sourceEventId: id,
        sourceSlotId: "s1",
        slug: id,
        title,
        description: null,
        timeKind: "timed",
        startsAt: "2026-09-12T13:30:00.000Z",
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
      },
    ],
  };
}

async function seeded() {
  const db = memoryDb();
  await runSync({
    db,
    now: NOW,
    fetchedBySource: {
      communitie: [item("a", "Telugu Poetry Night for Beginners"), item("b", "Hindi Poetry Night"), item("c", "Jazz Evening")],
    },
  });
  return db;
}

test("migrate seeds the vocabulary and sync stores each event's tags from its primary listing", async () => {
  const db = await seeded();
  expect((db.query("SELECT COUNT(*) AS n FROM tag").get() as { n: number }).n).toBe(TAGS.length);
  const tags = db
    .query(
      "SELECT e.title, GROUP_CONCAT(et.tag_id) AS tags FROM event e LEFT JOIN event_tag et ON et.event_id = e.id GROUP BY e.id ORDER BY e.title",
    )
    .all();
  expect(tags).toEqual([
    { title: "Hindi Poetry Night", tags: "activity:writing,language:hindi" },
    { title: "Jazz Evening", tags: null },
    { title: "Telugu Poetry Night for Beginners", tags: "activity:writing,language:telugu,skill:beginner" },
  ]);

  // A title change at the source re-decides the tags on the next sync, without leaving the old ones behind.
  await runSync({
    db,
    now: NOW,
    fetchedBySource: { communitie: [item("a", "Telugu Poetry Night"), item("b", "Hindi Poetry Night"), item("c", "Jazz Evening")] },
  });
  const a = db
    .query(
      "SELECT GROUP_CONCAT(tag_id) AS tags FROM event_tag JOIN event ON event.id = event_tag.event_id WHERE event.title = 'Telugu Poetry Night'",
    )
    .get();
  expect(a).toEqual({ tags: "activity:writing,language:telugu" });
});

test("/api/events filters by tag facets, one slug per facet, every facet required", async () => {
  const db = await seeded();
  const titles = async (query: string) => {
    const response = siteResponse(db, new Request(`http://localhost/api/events?${query}`), NOW);
    const body = (await (await response).json()) as { events: { title: string }[] };
    return body.events.map((e) => e.title).sort();
  };
  expect(await titles("activity=writing")).toEqual(["Hindi Poetry Night", "Telugu Poetry Night for Beginners"]);
  expect(await titles("activity=writing&language=telugu")).toEqual(["Telugu Poetry Night for Beginners"]);
  expect(await titles("language=hindi&skill=beginner")).toEqual([]);
  expect(await titles("")).toHaveLength(3);
  expect((await siteResponse(db, new Request("http://localhost/api/events?skill=telugu"), NOW)).status).toBe(400);
  expect((await siteResponse(db, new Request("http://localhost/api/events?language=klingon"), NOW)).status).toBe(400);
});

test("the listing page offers a dropdown per facet with events and filters by it", async () => {
  const db = await seeded();
  const all = await (await siteResponse(db, new Request("http://localhost/"), NOW)).text();
  expect(all).toContain('name="language"');
  expect(all).toContain("Telugu (1)");
  expect(all).toContain("Hindi (1)");
  // No event is outdoor, so no setting dropdown.
  expect(all).not.toContain('name="setting"');

  const telugu = await (await siteResponse(db, new Request("http://localhost/?language=telugu"), NOW)).text();
  expect(telugu).toContain("Telugu Poetry Night for Beginners");
  expect(telugu).not.toContain("Hindi Poetry Night");
  expect(telugu).toContain("Clear filters");
});

test("/api/events items carry their tag ids in vocabulary order", async () => {
  const db = await seeded();
  const body = eventListResponseSchema.parse(await (await siteResponse(db, new Request("http://localhost/api/events"), NOW)).json());
  const byTitle = Object.fromEntries(body.events.map((e) => [e.title, e.tags]));
  expect(byTitle["Telugu Poetry Night for Beginners"]).toEqual(["activity:writing", "skill:beginner", "language:telugu"]);
  expect(byTitle["Jazz Evening"]).toEqual([]);
});
