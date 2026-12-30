import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import { attachEvent, createSeries, resolveOrganiserId } from "../src/catalog/organiser.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { addMuteRule } from "../src/curation/mute.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import type { RawEvent } from "../src/ingestion/sources/communitie.js";
import { runSync } from "../src/ingestion/sync.js";
import { siteResponse } from "../src/web/index.js";
import { inviteCss } from "../src/web/site/inviteCard.js";
import { listHref, mapHref } from "../src/web/viewLinks.js";
import { communitieItems, memoryDb } from "./helpers.js";

/** S7: the listing, category and area pages and /e/<id> are React components on the shared tokens, with no client bundle. */
const NOW = () => new Date("2026-09-08T12:00:00Z");
const event: RawEvent = {
  id: "event-1",
  slug: "comedy-in-gachibowli",
  title: "Comedy in Gachibowli",
  status: "LIVE",
  approvalStatus: "APPROVED",
  categories: [{ slug: "comedy" }],
  minimumBasePrice: 0,
  timeSlots: [
    {
      venueName: "Gachibowli Arena",
      address: "Gachibowli, Hyderabad",
      scheduleSlots: [{ id: "slot-1", slotDate: "2026-09-12", startTime: "19:00:00" }],
    },
  ],
};

async function pages() {
  const db = memoryDb();
  await runSync({ db, fetchedBySource: communitieItems([event]) });
  const get = async (path: string) => siteResponse(db, new Request(`http://localhost${path}`), NOW).text();
  const id = /\/e\/([^"]+)"/.exec(await get("/"))![1]!;
  return { db, get, id };
}

test("the shared filters round-trip between the listing and the map (S7.3)", () => {
  const filters = { category: "comedy", area: "gachibowli", free: true };
  expect(mapHref(filters)).toBe("/map?category=comedy&area=gachibowli&free=1");
  expect(listHref(filters)).toBe("/?category=comedy&area=gachibowli&free=true");
  expect(mapHref({ category: null, area: null, free: false })).toBe("/map");
  expect(listHref({ category: null, area: null, free: false })).toBe("/");
});

test("List and Map links carry category, area and free in both directions (S7.3)", async () => {
  const { db, get } = await pages();
  const listing = await get("/?category=comedy&area=gachibowli&free=true");
  expect(listing).toContain('<a href="/?category=comedy&amp;area=gachibowli&amp;free=true" aria-current="page">List</a>');
  expect(listing).toContain('<a href="/map?category=comedy&amp;area=gachibowli&amp;free=1">Map</a>');
  // A programmatic page (/c/comedy) is the same page: its filters travel too.
  expect(await get("/c/comedy")).toContain('<a href="/map?category=comedy">Map</a>');

  const map = (await get("/map?category=comedy&area=gachibowli&free=1")).replaceAll("<!-- -->", "");
  expect(map).toContain('<a href="/?category=comedy&amp;area=gachibowli&amp;free=true">List</a>');
  // And the listing reads what the map wrote, and the other way round.
  expect(await get("/?free=1")).toContain('name="free" checked=""');
  db.close();
});

test("the listing and event pages run one script, the theme toggle's, and load no map bundle (S7.1)", async () => {
  const { db, get, id } = await pages();
  for (const path of ["/", "/c/comedy", "/in/gachibowli", "/today", `/e/${id}`, "/e/missing"]) {
    const html = await get(path);
    expect(html).not.toMatch(/\/assets\/(map|chunk|maplibre)/);
    expect(html).not.toContain("<script src");
    expect(html).not.toContain('type="module"');
    const scripts = [...html.matchAll(/<script([^>]*)>/g)].map((m) => m[1]!.trim());
    // The theme boot in the head, the toggle at the end, and on an event page the JSON-LD data block.
    expect(scripts.filter((s) => s !== 'type="application/ld+json"')).toEqual(["", ""]);
    expect(html).toContain('id="theme-toggle"');
    expect(html).toContain('class="brand-link"');
    expect(html).toContain("Inter Variable");
    expect(html).toContain('rel="preload" href="/assets/fonts/inter-latin.');
  }
  db.close();
});

test("the pages use the shared tokens and the shared chrome, and no color of their own (S7.1)", async () => {
  const { db, get } = await pages();
  const html = await get("/");
  expect(html).toContain("--color-primary: #181818"); // the generated DESIGN.md block
  expect(html).toContain(".view-switch");
  expect(html).toContain(".brand-link");
  const css = /<style>([\s\S]*?)<\/style>/.exec(html)![1]!;
  const generated = css.slice(0, css.indexOf("\n.i { flex"));
  expect(css.replace(generated, "")).not.toMatch(/#[0-9a-f]{3,8}(?![\w-])/i);
  for (const file of ["src/web/site/styles.ts", "src/web/ui/chrome.ts"])
    expect(fs.readFileSync(file, "utf8")).not.toMatch(/#[0-9a-f]{3,8}(?![\w-])/i);
  db.close();
});

test("the event page offers the source, the calendar and the map, and keeps its JSON-LD (S7.2)", async () => {
  const { db, get, id } = await pages();
  const html = await get(`/e/${id}`);
  expect(html).toContain(`href="/map?event=${id}"`);
  expect(html).toContain(`href="/e/${id}.ics"`);
  expect(html).toContain('<script type="application/ld+json">');
  expect(html).toContain('<p>Sat, 12 Sept, 7:00 PM</p><p>Gachibowli Arena</p><p class="meta">Gachibowli, Hyderabad</p><p>Free');
  db.close();
});

test("the string templates are gone (S7.2)", () => {
  expect(fs.existsSync("src/web/pages.ts")).toBe(false);
  const text = fs.readFileSync("src/web/pages.tsx", "utf8");
  for (const gone of ["function layout(", "function eventCard(", "function filterForm(", "brandLockup", "themeToggle("])
    expect(text).not.toContain(gone);
  expect(fs.readFileSync("src/web/theme.ts", "utf8")).not.toContain("function themeToggle");
  expect(fs.readFileSync("src/web/brand.ts", "utf8")).not.toContain("brandLockup");
});

test("the kind of event stands beside its price as the category icon from the sprite and the word", async () => {
  const db = memoryDb();
  await runSync({
    db,
    fetchedBySource: communitieItems([{ ...event, id: "m", slug: "gig", title: "A gig", categories: [{ slug: "music" }] }]),
  });
  const get = async (path: string) => siteResponse(db, new Request(`http://localhost${path}`), NOW).text();
  const id = /\/e\/([^"]+)"/.exec(await get("/"))![1]!;
  expect(await get(`/e/${id}`)).toMatch(
    /<span class="m-cat"><svg class="i cat-icon"[^>]*aria-hidden="true"[^>]*><use href="\/assets\/icons\/categories\.[0-9a-f]+\.svg#music"><\/use><\/svg>Music<\/span>/,
  );
  db.close();
});

describe("what a chat shows for a link", () => {
  const PHOTO = "https://example.org/poster.jpg";
  const AT = "2026-09-01T00:00:00.000Z";
  const STARTS = "2026-09-12T13:30:00.000Z";

  function site(...events: Array<Partial<Parameters<typeof putEvent>[1]>>) {
    const db = memoryDb();
    const venueId = resolveVenueId(db, { name: "Phoenix Arena", area: "gachibowli" });
    events.forEach((given, at) => {
      const id = `e${at + 1}`;
      putEvent(db, {
        id,
        title: "Quiz night",
        startsAt: STARTS,
        venueId,
        venueName: "Phoenix Arena",
        organiser: "Dice Club",
        at: AT,
        ...given,
      });
    });
    const get = async (path: string, headers = {}) => siteResponse(db, new Request(`http://localhost${path}`, { headers }), NOW).text();
    return { db, get };
  }

  /** The tags of a page's head by name, as they are written. */
  const tags = (html: string) =>
    Object.fromEntries(
      [...html.matchAll(/<meta (?:property|name)="((?:og|twitter):[^"]+)" content="([^"]*)"\/>/g)].map((m) => [m[1], m[2]]),
    );

  test("an event: its title, when and where, its address and its picture", async () => {
    const { get } = site({ slug: "quiz-night", imageUrl: PHOTO });
    expect(tags(await get("/e/quiz-night"))).toMatchObject({
      "og:title": "Quiz night",
      "og:description": "Sat, 12 Sept, 7:00 PM · Phoenix Arena",
      "og:url": "http://localhost/e/e1", // the id, so that it opens for good
      "og:image": PHOTO,
      "twitter:card": "summary_large_image",
    });
  });

  test("an event with no https picture has none, and a day without a time is the day alone", async () => {
    const { get } = site({ imageUrl: "http://example.org/poster.jpg", timeKind: "date-only" });
    const found = tags(await get("/e/e1"));
    expect(found).not.toHaveProperty("og:image");
    expect(found["twitter:card"]).toBe("summary");
    expect(found["og:description"]).toBe("Sat, 12 Sept · Phoenix Arena");
  });

  test("a long line ends after a whole word, in 80 characters", async () => {
    const lineAt = async (venueName: string) => tags(await site({ venueName }).get("/e/e1"))["og:description"]!;
    const line = await lineAt("The Upstairs Rehearsal Room of the Old Lakeside Community Theatre and Library");
    expect(line).toBe("Sat, 12 Sept, 7:00 PM · The Upstairs Rehearsal Room of the Old Lakeside…");
    expect(line.length).toBeLessThanOrEqual(80);
    expect(await lineAt("X".repeat(90))).toBe("Sat, 12 Sept, 7:00 PM…");
  });

  test("an event that is over says so first", async () => {
    const { get } = site({ startsAt: "2026-09-05T13:30:00.000Z" });
    expect(tags(await get("/e/e1"))["og:description"]).toBe("This event is over. Sat, 5 Sept, 7:00 PM · Phoenix Arena");
  });

  test("a called-off event says so and has no picture", async () => {
    const { db, get } = site({ imageUrl: PHOTO });
    db.query("UPDATE event SET state = 'cancelled'").run();
    const found = tags(await get("/e/e1"));
    expect(found).toMatchObject({
      "og:title": "Quiz night",
      "og:description": "Called off. This event is not happening.",
      "og:url": "http://localhost/e/e1",
      "twitter:card": "summary",
    });
    expect(found).not.toHaveProperty("og:image");
  });

  test("a title with quotes and angle brackets is escaped", async () => {
    const { get } = site({ title: '"Loud" <b>quiz</b>' });
    expect(tags(await get("/e/e1"))["og:title"]).toBe("&quot;Loud&quot; &lt;b&gt;quiz&lt;/b&gt;");
  });

  test("a host: the first picture of what is to come, and the words alone when nothing is", async () => {
    const words = {
      "og:title": "Dice Club",
      "og:description": "Dates in Hyderabad with Dice Club",
      "og:url": "http://localhost/o/dice-club",
    };
    const past = { startsAt: "2026-09-05T13:30:00.000Z", imageUrl: "https://example.org/past.jpg" };
    const ahead = site(past, {}, { startsAt: "2026-09-13T13:30:00.000Z", imageUrl: PHOTO });
    expect(tags(await ahead.get("/o/dice-club"))).toMatchObject({ ...words, "og:image": PHOTO });
    const found = tags(await site(past).get("/o/dice-club"));
    expect(found).toMatchObject(words);
    expect(found).not.toHaveProperty("og:image");
  });

  test("addresses are https when the proxy says the page is, and as asked for when it does not", async () => {
    const { get } = site({});
    const all = async (headers = {}) => [
      tags(await get("/e/e1", headers))["og:url"],
      /<loc>([^<]*\/e\/[^<]*)<\/loc>/.exec(await get("/sitemap.xml", headers))?.[1],
      JSON.parse(await get("/api/events", headers)).events[0].url,
    ];
    expect(await all({ "x-forwarded-proto": "https" })).toEqual(Array(3).fill("https://localhost/e/e1"));
    expect(await all()).toEqual(Array(3).fill("http://localhost/e/e1"));
    expect(await all({ "x-forwarded-proto": "http" })).toEqual(Array(3).fill("http://localhost/e/e1"));
  });

  describe("the event page", () => {
    const main = (html: string) => /class="button primary source"[^>]*><span>([^<]*)</.exec(html)?.[1];

    test("the main button says what happens, by the name people know the site by", async () => {
      const booking = (source: string, url: string) => site({ source, url }).get("/e/e1");
      for (const [source, url, words] of [
        ["luma", "https://lu.ma/quiz", "Book on Luma"],
        ["allevents", "https://allevents.in/quiz", "Book on AllEvents"],
        ["agent:grok", "https://www.dice.example/quiz", "Book on dice.example"],
        ["manual", "https://www.dice.example/quiz", "Book on dice.example"],
        ["manual", "https://forms.gle/abc", "Book on Google Forms"],
        ["manual", "https://wa.me/message/ABC", "Message the host on WhatsApp"],
        ["manual", "https://instagram.com/dice", "Message the host on Instagram"],
      ] as const) {
        const html = await booking(source, url);
        expect(main(html)).toBe(words);
        expect(html).toContain('href="/go/e1" rel="nofollow noopener noreferrer"');
      }
      const none = await booking("manual", "");
      expect(none).not.toMatch(/button primary|\/go\/|Manual/);
      expect(none).toContain("Add to calendar");
    });

    test("an event that is over has no Book and no calendar, only a quiet link to where it was listed", async () => {
      const html = await site({ startsAt: "2026-09-05T13:30:00.000Z", source: "luma" }).get("/e/e1");
      expect(html).not.toMatch(/class="button|Book on|\.ics/);
      expect(html).toContain('<a class="link" href="/go/e1" rel="nofollow noopener noreferrer">See where it was listed, on Luma</a>');
    });

    test("the picture comes with its credit, and without one there is neither", async () => {
      const html = await site({ imageUrl: PHOTO, source: "luma" }).get("/e/e1");
      expect(html).toMatch(new RegExp(`<img src="${PHOTO}" alt=""[^>]*referrerPolicy="no-referrer"`));
      expect(html).toContain("Listing and photo from Luma");
      expect(await site({ imageUrl: PHOTO, url: "https://wa.me/message/ABC" }).get("/e/e1")).toContain(
        "Details from the host&#x27;s WhatsApp",
      );
      expect(await site({ source: "luma" }).get("/e/e1")).not.toMatch(/<figure|photo from/);
    });

    test("what is not known is said once or left out", async () => {
      const html = await site({ organiser: null, timeKind: "date-only" }).get("/e/e1");
      expect(html).toContain("Price not listed");
      for (const gone of ["What to expect", "Getting home", "About</h2>", "Tickets</h2>", "eviews", "More from", "Also that"])
        expect(html).not.toContain(gone);
    });

    test("a missed last train is in view, and the rest is behind one line", async () => {
      const { db, get } = site({ endsAt: "2026-09-12T18:45:00.000Z" });
      db.run("UPDATE venue SET lat = 17.4472, lng = 78.4005, geocode_state = 'manual'");
      const [seen, folded] = (await get("/e/e1")).split('<div class="facts">')[1]!.split("<details>") as [string, string];
      expect(seen).toContain("Madhapur metro, Blue Line.");
      expect(seen).toContain("Count on the metro having stopped by then, and plan a ride home.");
      expect(folded).toContain("The last trains leave the end stations");
      expect(folded).toContain("Metro timings");
    });
  });

  describe("what else is on, under an event", () => {
    const day = (date: string, time = "19:00") => new Date(`${date}T${time}:00+05:30`).toISOString();
    /** The heading and the titles under it. */
    const more = (html: string) => {
      const [, heading, rows] = /<h2 id="more"[^>]*>([^<]*)<\/h2>([\s\S]*?)<\/section>/.exec(html) ?? [];
      return heading && [heading, ...[...rows!.matchAll(/<h3><a href="\/e\/([^"]+)"/g)].map((m) => m[1])];
    };

    test("the host's next dates, one of each series or run, three at most and none that is over, muted or off", async () => {
      const { db, get } = site(
        {},
        { startsAt: day("2026-09-07") },
        { startsAt: day("2026-09-20"), title: "Weekly games" },
        { startsAt: day("2026-09-27"), title: "Weekly games" },
        { startsAt: day("2026-09-14"), title: "Hidden night" },
        { startsAt: day("2026-09-15") },
        { startsAt: day("2026-09-16"), state: "delisted" },
        { startsAt: day("2026-09-17"), sourceEventId: "run", slotId: "1" },
        { startsAt: day("2026-09-18"), sourceEventId: "run", slotId: "2" },
        { startsAt: day("2026-09-30") },
        { startsAt: day("2026-10-01") },
        { startsAt: day("2026-09-13"), organiser: "Another Club" },
      );
      const organiserId = resolveOrganiserId(db, "Dice Club", AT)!;
      const seriesId = createSeries(db, { organiserId, title: "Games", ruleText: null, defaultVenueId: null }, AT);
      for (const id of ["e3", "e4"]) attachEvent(db, id, { organiserId, seriesId, newcomerNote: null }, AT);
      addMuteRule(db, "title", "hidden night");
      db.query("UPDATE event SET state = 'cancelled' WHERE id = 'e6'").run();
      expect(more(await get("/e/e1"))).toEqual(["More from Dice Club", "e8", "e3", "e10"]);
      // The page of one that is over leads on too.
      expect(more(await get("/e/e2"))).toEqual(["More from Dice Club", "e1", "e8", "e3"]);
      expect(more(await get("/e/e11"))).toEqual(["More from Dice Club", "e1", "e8", "e3"]);
    });

    test("without a host's, that evening's in the same area or of the same kind", async () => {
      const alone = { organiser: null, area: "gachibowli", category: "comedy" };
      const { get } = site(
        alone,
        { ...alone, area: "madhapur", startsAt: day("2026-09-12", "17:00") },
        { ...alone, startsAt: day("2026-09-12", "21:00") },
        { ...alone, area: "madhapur", category: "music" },
        { ...alone, startsAt: day("2026-09-12", "11:00") },
        { ...alone, startsAt: day("2026-09-13") },
        { ...alone, startsAt: day("2026-09-14"), area: "other", category: "other" },
        { ...alone, startsAt: day("2026-09-14"), area: "other", category: "other" },
      );
      expect(more(await get("/e/e1"))).toEqual(["Also that evening", "e3", "e2"]);
      expect(more(await get("/e/e5"))).toEqual(["Also that day", "e1", "e3", "e2"]);
      // "Other" is nothing two events have in common.
      expect(more(await get("/e/e7"))).toBeUndefined();
    });
  });

  describe("an invite, /i/<id>", () => {
    test("is the event's page under an invite, kept out of search, and calls itself no ticket", async () => {
      const { db, get } = site({ imageUrl: PHOTO, slug: "quiz-night", url: "https://example.org/book" });
      const html = await get("/i/e1");
      expect(tags(html)).toMatchObject({
        "og:title": "You&#x27;re invited: Quiz night",
        "og:description": "Sat, 12 Sept, 7:00 PM · Phoenix Arena",
        "og:url": "http://localhost/i/e1",
        "og:image": PHOTO,
      });
      expect(html).toContain('<meta name="robots" content="noindex"/>');
      expect(html).not.toContain("ld+json");
      expect(html).toContain("This is an invite, not an entry ticket. The names were typed by whoever sent it.");
      expect(html).toContain('<bdi id="invite-to">You</bdi>');
      expect(html).toContain('<bdi id="invite-from">Somebody</bdi> asked you along');
      expect(html.replace("not an entry ticket", "")).not.toMatch(/admit one|entry ticket|\bseat\b/i);
      const reply = new URL(/href="(https:\/\/wa\.me\/[^"]+)"/.exec(html)![1]!.replaceAll("&#x27;", "'"));
      expect([...reply.searchParams]).toEqual([["text", "Yes, I'm in for Quiz night, Sat, 12 Sept, 7:00 PM.\nhttp://localhost/e/e1"]]);
      // One first button. The event's own steps back, and only here.
      expect(html.match(/button primary/g)).toHaveLength(1);
      expect(html).toContain('class="button secondary source"');
      const plain = await get("/e/e1");
      expect(plain).toContain('class="button primary source"');
      expect(plain).not.toMatch(/invite|noindex/);
      expect(await get("/i/quiz-night")).toBe(html);
      expect((await get("/sitemap.xml")) + (await get("/robots.txt"))).not.toContain("/i/");
      db.close();
    });

    test("draws its card with colors every phone can read", () => {
      const css = inviteCss();
      expect(css).not.toMatch(/color-mix|undefined/);
      for (const [hex] of css.matchAll(/#[0-9a-z]+/g)) expect(hex).toMatch(/^#([0-9a-f]{6}|[0-9a-f]{8})$/);
    });

    test("counts as a view of the event", () => {
      const { db } = site({});
      const seen: string[][] = [];
      siteResponse(db, new Request("http://localhost/i/e1"), NOW, { onView: (kind, id) => void seen.push([kind, id]) });
      expect(seen).toEqual([["event", "e1"]]);
    });

    test("to an event that is not there, is over or was called off is the page /e/ has", async () => {
      const { db, get } = site({}, { startsAt: "2026-09-05T13:30:00.000Z" }, {});
      db.query("UPDATE event SET state = 'cancelled' WHERE id = 'e3'").run();
      for (const id of ["none", "e2", "e3"]) expect([id, await get(`/i/${id}`)]).toEqual([id, await get(`/e/${id}`)]);
      expect(siteResponse(db, new Request("http://localhost/i/none"), NOW).status).toBe(404);
    });
  });
});
