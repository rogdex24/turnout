import { expect, test } from "bun:test";
import fs from "node:fs";
import path from "node:path";
import {
  type DistrictRawEvent,
  fetchAllEvents,
  hyderabadSitemapUrls,
  LISTING_URLS,
  parseEventDetailPage,
  parseListingPage,
  parseSitemapEventUrls,
  SITEMAP_URL,
  toOccurrence,
} from "../src/ingestion/sources/district.js";
import { runSync } from "../src/ingestion/sync.js";
import type { FetchLike } from "../src/utils/http.js";
import { memoryDb } from "./helpers.js";

const fixturesDir = path.join(import.meta.dir, "fixtures");
const listingHtml = fs.readFileSync(path.join(fixturesDir, "district-upcoming-hyderabad.html"), "utf8");
const detailHtml = fs.readFileSync(path.join(fixturesDir, "district-event-detail.html"), "utf8");
const ticketsHtml = fs.readFileSync(path.join(fixturesDir, "district-event-tickets.html"), "utf8");
const sitemapXml = fs.readFileSync(path.join(fixturesDir, "district-event-detail-pages-snippet.xml"), "utf8");

const jsonLd = (body: object) => `<script type="application/ld+json">${JSON.stringify(body)}</script>`;
/** An event's own page: its JSON-LD names the legal account, and the page's data the name shown beside it. */
const detailPage = (event: object, shown: string) => {
  const data = `{"brand_id":${JSON.stringify({ name: "LEGAL PERSON", display_name: shown })}}`;
  return `${jsonLd({ ...event, organizer: { name: "LEGAL PERSON" } })}<script>self.__next_f.push([1,${JSON.stringify(data)}])</script>`;
};

test("parses District city ItemList JSON-LD into raw events", () => {
  const events = parseListingPage(listingHtml);
  expect(events.length).toBeGreaterThan(5);
  const otherSide = events.find((event) => event.id.includes("cera-khin"));
  expect(otherSide?.venueName).toContain("Nanakramguda");
  expect(otherSide?.startsAt).toBe("2026-09-12T14:30:00.000Z");
  expect(otherSide?.priceMin).toBe(1000);
});

test("parses a District event detail Event JSON-LD", () => {
  const event = parseEventDetailPage(detailHtml);
  expect(event?.id).toBe("ruhbaru-orchestral-qawwali-project-hyderabad-2026-buy-tickets");
  expect(event?.startsAt).toBe("2026-12-12T14:00:00.000Z");
  expect(event?.priceMin).toBe(2099);
  // This page has only the legal name of the account, which is never shown.
  expect(event?.organiserName).toBeNull();
  expect(toOccurrence(event!, new Date("2026-09-08T12:00:00Z"))?.organiser).toBeNull();
});

test("the host is the name District shows, and never the account's legal name", () => {
  const event = {
    "@type": "Event",
    name: "Clay",
    url: "https://www.district.in/events/clay-hyderabad",
    organizer: { name: "LEGAL  PERSON" },
  };
  /** The page's data comes as strings pushed one after another, cut anywhere. */
  const page = (data: string) =>
    `${jsonLd(event)}${[data.slice(0, 40), data.slice(40)].map((part) => `<script>self.__next_f.push([1,${JSON.stringify(part)}])</script>`).join("")}`;
  const brand = (fields: object) =>
    `{"city":{"display_name":"Hyderabad"},"brand_id":${JSON.stringify({ rating: { likes: 2 }, ...fields })},"x":1}`;
  const host = (html: string) => parseEventDetailPage(html)?.organiserName;
  expect(host(page(brand({ name: "LEGAL PERSON", display_name: 'Clay "House"' })))).toBe('Clay "House"');
  // Someone else's block, one with no other name, one that cannot be read, and none at all. The legal name can be a private
  // person's, so an event with only that has no host. This test used to expect the legal name here.
  expect(host(page(brand({ name: "ANOTHER", display_name: "Another" })))).toBeNull();
  expect(host(page(brand({ name: "LEGAL PERSON" })))).toBeNull();
  expect(host(page('{"brand_id":{"name":"LEGAL PERSON","display_name":}}'))).toBeNull();
  expect(host(jsonLd(event))).toBeNull();
  // A city page names no host today. If it ever does, that is the legal name too.
  expect(parseListingPage(jsonLd({ "@type": "ItemList", itemListElement: [{ item: event }] }))[0]?.organiserName).toBeNull();
});

test("asks a listed event's own page for its host, and keeps the event when that page fails or is another event's", async () => {
  const ids = ["a", "b", "c"].map((id) => `${id}-hyderabad`);
  const records = ids.map((id) => raw({ id, sourceUrl: `https://www.district.in/events/${id}` }));
  const event = (record: DistrictRawEvent) => ({
    "@type": "Event",
    name: record.title,
    url: record.sourceUrl,
    startDate: record.startsAt,
    location: { name: record.venueName },
  });
  const fetchImpl: FetchLike = async (url) => {
    if (url.includes("sitemap")) return new Response("<urlset></urlset>");
    if (url === records[0]!.sourceUrl) return new Response(detailPage(event(records[0]!), "Clay  House "));
    if (url === records[1]!.sourceUrl) return new Response("unavailable", { status: 503 });
    if (url === records[2]!.sourceUrl) return new Response(detailPage(event(records[0]!), "Clay House"));
    return new Response(jsonLd({ "@type": "ItemList", itemListElement: records.map((record) => ({ item: event(record) })) }));
  };
  const events = await fetchAllEvents({ fetchImpl, sleepMs: 0 });
  expect(events.map((e) => [e.id, e.organiserName])).toEqual([
    ["a-hyderabad", "Clay House"],
    ["b-hyderabad", null],
    ["c-hyderabad", null],
  ]);
});

test("stops asking listed events' pages after three failures in a row, keeps the events, and goes on after fewer", async () => {
  const records = Array.from({ length: 9 }, (_, i) =>
    raw({ id: `e${i}-hyderabad`, sourceUrl: `https://www.district.in/events/e${i}-hyderabad` }),
  );
  const event = (record: DistrictRawEvent) => ({
    "@type": "Event",
    name: record.title,
    url: record.sourceUrl,
    startDate: record.startsAt,
    location: { name: record.venueName },
  });
  const read = async (fails: number[]) => {
    const asked: string[] = [];
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes("sitemap")) return new Response("<urlset></urlset>");
      const index = records.findIndex((record) => record.sourceUrl === url);
      if (index < 0)
        return new Response(jsonLd({ "@type": "ItemList", itemListElement: records.map((record) => ({ item: event(record) })) }));
      asked.push(url);
      return fails.includes(index) ? new Response("", { status: 503 }) : new Response(detailPage(event(records[index]!), "Clay House"));
    };
    return { events: await fetchAllEvents({ fetchImpl, sleepMs: 0 }), asked };
  };
  const down = await read([1, 2, 3, 4, 5, 6, 7, 8]);
  expect(down.asked).toHaveLength(4);
  expect(down.events).toHaveLength(9);
  expect((await read([0, 1, 3, 4, 6, 7])).asked).toHaveLength(9);
});

test("only a District page is asked for a host, whatever URL a listing carries", async () => {
  const elsewhere = [
    "http://169.254.169.254/events/a-hyderabad",
    "http://www.district.in/events/b-hyderabad",
    "https://www.district.in.example.com/events/c-hyderabad",
    "https://www.district.in@example.com/events/d-hyderabad",
    "https://www.district.in:8443/events/e-hyderabad",
    "file:///events/f-hyderabad",
    "/events/g-hyderabad",
  ];
  const event = (url: string) => ({ "@type": "Event", name: "Clay", url, startDate: raw().startsAt });
  const asked: string[] = [];
  const fetchImpl: FetchLike = async (url) => {
    asked.push(url);
    if (url.includes("sitemap")) return new Response("<urlset></urlset>");
    if (LISTING_URLS.includes(url))
      return new Response(jsonLd({ "@type": "ItemList", itemListElement: elsewhere.map((listed) => ({ item: event(listed) })) }));
    return new Response(detailPage(event(url), "Clay House"));
  };
  const events = await fetchAllEvents({ fetchImpl, sleepMs: 0 });
  expect(asked).toEqual([...LISTING_URLS, SITEMAP_URL]);
  expect(events.map((e) => [e.sourceUrl, e.organiserName])).toEqual(elsewhere.map((url) => [url, null]));
});

test("sitemap parsing keeps only Hyderabad event URLs", () => {
  const urls = parseSitemapEventUrls(sitemapXml);
  expect(urls.length).toBe(3);
  expect(hyderabadSitemapUrls(urls)).toEqual([
    "https://www.district.in/events/ruhbaru-orchestral-qawwali-project-hyderabad-2026-buy-tickets",
    "https://www.district.in/events/gold-foil-art-date-hyderabad-aug1-2026-buy-tickets",
  ]);
});

function raw(overrides: Partial<DistrictRawEvent> = {}): DistrictRawEvent {
  return {
    id: "clay-sculpting-hyderabad-aug1-2026-buy-tickets",
    title: "Clay Sculpting Hyderabad",
    sourceUrl: "https://www.district.in/events/clay-sculpting-hyderabad-aug1-2026-buy-tickets",
    description: "Hands-on clay workshop",
    startsAt: "2026-09-20T13:30:00.000Z",
    endsAt: "2026-09-20T15:30:00.000Z",
    venueName: "Red Rhino, Hyderabad",
    address: "Hyderabad, IN",
    latitude: 17.4,
    longitude: 78.4,
    priceMin: 999,
    tickets: null,
    imageUrl: null,
    organiserName: null,
    ...overrides,
  };
}

test("holds non-Hyderabad leftovers and events without a start time", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  expect(
    toOccurrence(
      raw({
        id: "fifa-india-vs-brazil-buy-tickets",
        sourceUrl: "https://www.district.in/events/fifa-international-friendly-india-vs-brazil-buy-tickets",
        venueName: "Vivekananda Yuba Bharati Krirangan (VYBK)",
        address: "Kolkata, IN",
      }),
      now,
    ),
  ).toBeNull();
  expect(toOccurrence(raw({ startsAt: null }), now)).toBeNull();
});

test("normalises a District event into one occurrence keyed by start day", () => {
  const occurrence = toOccurrence(raw(), new Date("2026-09-08T12:00:00Z"));
  expect(occurrence?.sourceSlotId).toBe("2026-09-20");
  expect(occurrence?.isFree).toBe(false);
  expect(occurrence?.priceMin).toBe(999);
});

test("a District midnight with no end is a day with no time, and one with an end is a time", () => {
  const raw = parseListingPage(listingHtml).find((event) => toOccurrence(event, new Date("2026-09-08T12:00:00Z")) !== null)!;
  const at = (endsAt: string | null) =>
    toOccurrence({ ...raw, startsAt: "2026-10-09T18:30:00.000Z", endsAt }, new Date("2026-09-08T12:00:00Z"))?.timeKind;
  expect(at(null)).toBe("date-only");
  expect(at("2026-10-09T21:30:00.000Z")).toBe("timed");
});

test("sync stores District rows under source=district without breaking Communitie", async () => {
  const db = memoryDb();
  const districtRaw = raw();
  const result = await runSync({
    db,
    fetchedBySource: {
      district: [
        {
          id: districtRaw.id,
          raw: districtRaw,
          occurrences: [toOccurrence(districtRaw, new Date("2026-09-08T12:00:00Z"))!],
        },
      ],
    },
  });
  expect(result.created).toBe(1);
  expect(result.sourceErrors).toEqual({});
  const row = db.prepare("SELECT source, title FROM event_summary WHERE state = 'active'").get() as {
    source: string;
    title: string;
  };
  expect(row.source).toBe("district");
  expect(row.title).toContain("Clay Sculpting");
  db.close();
});

test("a failing source does not fail the whole sync or delist a sibling source", async () => {
  const db = memoryDb();
  const districtRaw = raw();
  // Before the event starts: one that has started is not delisted whatever a source says.
  const now = () => new Date("2026-09-08T12:00:00Z");
  await runSync({
    db,
    now,
    fetchedBySource: {
      district: [
        {
          id: districtRaw.id,
          raw: districtRaw,
          occurrences: [toOccurrence(districtRaw, now())!],
        },
      ],
    },
  });

  const failingFetch: FetchLike = async () => {
    throw new Error("boom");
  };

  // Second run: only Communitie is asked to fetch and it fails; District must stay active untouched.
  const second = await runSync({
    db,
    now,
    sources: ["communitie"],
    fetchImpl: failingFetch,
    sleepMs: 0,
  });
  expect(second.sourceErrors.communitie).toMatch(/boom/);
  expect(second.delisted).toBe(0);
  const still = db
    .prepare(
      "SELECT l.state AS status, l.missed_runs AS missed FROM listing l JOIN source s ON s.id = l.source_id WHERE s.key = 'district'",
    )
    .get() as {
    status: string;
    missed: number;
  };
  expect(still.status).toBe("active");
  expect(still.missed).toBe(0);
  db.close();
});

test("a District cover is kept only when it is an absolute https URL", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  expect(toOccurrence(raw({ imageUrl: "https://cdn.example/p.jpg" }), now)?.imageUrl).toBe("https://cdn.example/p.jpg");
  expect(toOccurrence(raw({ imageUrl: "http://cdn.example/p.jpg" }), now)?.imageUrl).toBeNull();
});

test("incomplete District details cannot authorize delisting at the health threshold", async () => {
  const db = memoryDb();
  const now = new Date("2026-09-08T12:00:00Z");
  const records = ["a", "b", "c", "d"].map((id) =>
    raw({
      id: `${id}-hyderabad`,
      sourceUrl: `https://www.district.in/events/${id}-hyderabad`,
    }),
  );
  await runSync({
    db,
    fetchedBySource: {
      district: records.map((record) => ({
        id: record.id,
        raw: record,
        occurrences: [toOccurrence(record, now)!],
      })),
    },
  });
  const listing = `<script type="application/ld+json">${JSON.stringify({
    "@type": "ItemList",
    itemListElement: records.slice(0, 2).map((record) => ({
      item: {
        "@type": "Event",
        name: record.title,
        url: record.sourceUrl,
        startDate: record.startsAt,
        location: { name: record.venueName },
      },
    })),
  })}</script>`;
  const fetchImpl: FetchLike = async (url) => {
    if (String(url).includes("sitemap"))
      return new Response(`<urlset>${records.map((record) => `<url><loc>${record.sourceUrl}</loc></url>`).join("")}</urlset>`);
    if (String(url).includes("upcoming-events-in-hyderabad") || String(url).includes("events-this-weekend-in-hyderabad"))
      return new Response(listing);
    return new Response("unavailable", { status: 503 });
  };
  for (let i = 0; i < 2; i++) {
    const result = await runSync({ db, sources: ["district"], fetchImpl, sleepMs: 0, now: () => now });
    expect(result.sourceErrors.district).toContain("503");
    expect(result.delisted).toBe(0);
  }
  expect(db.query("SELECT COUNT(*) AS n FROM listing WHERE state = 'active' AND missed_runs = 0").get()).toEqual({ n: 4 });
  db.close();
});

test("district rejects non-http source URLs at normalization", () => {
  const now = new Date("2026-09-08T12:00:00Z");
  for (const sourceUrl of [
    "javascript:alert(1)",
    "data:text/html,hi",
    "//example.test/event",
    "/event",
    "https://",
    "http:/example.test/event",
  ]) {
    expect(toOccurrence(raw({ sourceUrl }), now)).toEqual(null);
  }
  expect(toOccurrence(raw({ sourceUrl: "http://example.test/event" }), now)).not.toEqual(null);
});

test("District skips an event whose page has no date yet, and keeps the rest", async () => {
  const dated = raw({ id: "dated-hyderabad-buy-tickets", sourceUrl: "https://www.district.in/events/dated-hyderabad-buy-tickets" });
  const undated = raw({ id: "undated-hyderabad-buy-tickets", sourceUrl: "https://www.district.in/events/undated-hyderabad-buy-tickets" });
  const page = (record: typeof dated, startDate?: string) =>
    `<script type="application/ld+json">${JSON.stringify({ "@type": "Event", name: record.title, url: record.sourceUrl, startDate })}</script>`;
  const fetchImpl: FetchLike = async (url) => {
    if (String(url).includes("sitemap"))
      return new Response(`<urlset>${[undated, dated].map((r) => `<url><loc>${r.sourceUrl}</loc></url>`).join("")}</urlset>`);
    if (String(url) === undated.sourceUrl) return new Response(page(undated));
    if (String(url) === dated.sourceUrl) return new Response(page(dated, "2027-01-02T18:00:00+05:30"));
    return new Response("");
  };
  const events = await fetchAllEvents({ fetchImpl, sleepMs: 0, fetchDetails: true });
  expect(events.map((event) => event.sourceUrl)).toEqual([dated.sourceUrl]);
});

test("many District pages without a date fail the run, so nothing is delisted for it", async () => {
  const db = memoryDb();
  const now = new Date("2026-09-08T12:00:00Z");
  const records = Array.from({ length: 20 }, (_, i) =>
    raw({ id: `event-${i}-hyderabad`, sourceUrl: `https://www.district.in/events/event-${i}-hyderabad` }),
  );
  const sync = (undated: number) => {
    const fetchImpl: FetchLike = async (url) => {
      if (url.includes("sitemap"))
        return new Response(`<urlset>${records.map((r) => `<url><loc>${r.sourceUrl}</loc></url>`).join("")}</urlset>`);
      const i = records.findIndex((record) => record.sourceUrl === url);
      const record = records[i];
      if (!record) return new Response("");
      // A date that is not text is one the parser does not know.
      const startDate = i < undated ? { at: record.startsAt } : record.startsAt;
      const event = { "@type": "Event", name: `${record.title} ${i}`, url, startDate, location: { name: record.venueName } };
      return new Response(`<script type="application/ld+json">${JSON.stringify(event)}</script>`);
    };
    return runSync({ db, sources: ["district"], fetchImpl, sleepMs: 0, now: () => now });
  };
  expect((await sync(0)).sourceErrors).toEqual({});
  for (let i = 0; i < 3; i++) {
    const result = await sync(6);
    expect(result.sourceErrors.district).toContain("6 of 20 District event pages have no start date");
    expect(result.delisted).toBe(0);
  }
  // A few are events announced early, as before.
  expect((await sync(5)).sourceErrors).toEqual({});
  db.close();
});

test("District rejects invalid required detail dates and capped crawls", async () => {
  const record = raw({ startsAt: "not-a-date" });
  const detail = `<script type="application/ld+json">${JSON.stringify({ "@type": "Event", name: record.title, url: record.sourceUrl, startDate: record.startsAt })}</script>`;
  const fetchImpl: FetchLike = async (url) => {
    if (String(url).includes("sitemap")) return new Response(`<urlset><url><loc>${record.sourceUrl}</loc></url></urlset>`);
    if (String(url) === record.sourceUrl) return new Response(detail);
    return new Response("");
  };
  await expect(fetchAllEvents({ fetchImpl, sleepMs: 0, fetchDetails: true })).rejects.toThrow("start date");
  await expect(fetchAllEvents({ fetchImpl, sleepMs: 0, fetchDetails: true, maxDetailFetches: 0 })).rejects.toThrow("limit");
});

test("keeps every ticket a District page prints, in its words and order, with what is sold out", () => {
  const event = parseEventDetailPage(ticketsHtml)!;
  const occurrence = toOccurrence(event, new Date("2026-12-28T12:00:00Z"))!;
  // The source's own lowest price is a women's ticket, and stays as its claim.
  expect(occurrence.priceMin).toBe(2999);
  expect(occurrence.tickets).toEqual([
    { name: "GA Early Bird Female Unlimited", price: 2999, sold_out: false },
    { name: "Weekend Deals: GA Early Bird Female Unlimited", price: 2999, sold_out: true },
    { name: "Weekend Deals: GA Early Bird Male Unlimited", price: 3999, sold_out: true },
    { name: "Weekend Deals: GA Early Bird Couple Unlimited", price: 6499, sold_out: true },
    { name: "Weekend Deals: VIP Early Bird Female Unlimited", price: 3499, sold_out: true },
    { name: "Weekend Deals: VIP Early Bird Male Unlimited", price: 4499, sold_out: true },
    { name: "Weekend Deals: VIP Early Bird Couple Unlimited", price: 7499, sold_out: true },
    { name: "Mezzanine 1 – Table for 8 Pax", price: 75000, sold_out: false },
    { name: "Ground Floor Premium – Table for 10 Pax", price: 100000, sold_out: false },
    { name: "EB VIP Unlimited Pack of 4", price: 15698, sold_out: false },
  ]);
});

test("a listed event takes its tickets from its own page, and none is made up when that page fails", async () => {
  const records = ["a", "b"].map((id) => raw({ id: `${id}-hyderabad`, sourceUrl: `https://www.district.in/events/${id}-hyderabad` }));
  const event = (record: DistrictRawEvent) => ({ "@type": "Event", name: record.title, url: record.sourceUrl, startDate: record.startsAt });
  const offers = {
    "@type": "AggregateOffer",
    lowPrice: 0,
    offers: [
      { name: "Female", price: 0 },
      { name: "Male", price: 500 },
    ],
  };
  const fetchImpl: FetchLike = async (url) => {
    if (url.includes("sitemap")) return new Response("<urlset></urlset>");
    if (url === records[0]!.sourceUrl) return new Response(jsonLd({ ...event(records[0]!), offers })); // two records above
    if (url === records[1]!.sourceUrl) return new Response("unavailable", { status: 503 });
    return new Response(jsonLd({ "@type": "ItemList", itemListElement: records.map((record) => ({ item: event(record) })) }));
  };
  const [a, b] = await fetchAllEvents({ fetchImpl, sleepMs: 0 });
  expect(a?.tickets?.map((t) => t.name)).toEqual(["Female", "Male"]);
  expect(b?.tickets).toBeNull();
  expect(toOccurrence(a!, new Date("2026-09-08T12:00:00Z"))?.isFree).toBe(false);
});

test("bounds the tickets: 12 at most, those on sale before sold-out ones, clean short names and real prices", () => {
  const read = (offers: unknown) =>
    parseEventDetailPage(jsonLd({ "@type": "Event", name: "Clay", url: "https://www.district.in/events/clay-hyderabad", offers }))?.tickets;
  const offer = (name: unknown, price: unknown, availability = "http://schema.org/InStock") => ({ name, price, availability });
  expect(
    read({
      offers: [offer("  Early   Bird ", "499"), offer("", 5), offer("Free text", "Free"), offer("Minus", -1), offer("None", null), "x"],
    }),
  ).toEqual([{ name: "Early Bird", price: 499, sold_out: false }]);
  expect(read({ offers: [offer("x".repeat(500), 1)] })?.[0]?.name).toHaveLength(120);
  const many = Array.from({ length: 14 }, (_, i) => offer(`T${i}`, i, i < 3 ? "http://schema.org/SoldOut" : undefined));
  expect(read({ offers: many })?.map((t) => t.name)).toEqual(["T0", ...Array.from({ length: 11 }, (_, i) => `T${i + 3}`)]);
  // The men's ticket is what says the women's price is not everyone's, so it is never the one that is cut.
  const phases = Array.from({ length: 12 }, (_, i) => offer(`Phase ${i + 1} Female`, 500 + i));
  expect(read({ offers: [...phases, offer("Male", 3000)] })?.at(-1)?.name).toBe("Male");
  // One plain offer, and a page with no offers, name no ticket.
  expect(read(offer(undefined, 500))).toEqual([]);
  expect(read(undefined)).toEqual([]);
});
