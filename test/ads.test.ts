import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { apiResponse } from "../src/admin/server.js";
import { adHosts, failedSearches, followAdHost, SEARCHES, searchAds, searchDueAds, setAdHostRejected } from "../src/ingestion/ads.js";
import { addAccounts, instagramAccounts, type Reader, readAccount } from "../src/ingestion/instagram.js";
import { migrate } from "../src/migrate.js";
import { fixedClock } from "../src/utils/clock.js";
import { openDb } from "../src/utils/openDb.js";
import { indianMobile } from "./appHelpers.js";
import { memoryDb } from "./helpers.js";

// Every ad, page and name here is made up.

// A Wednesday, 11:30 in India.
const NOW = "2026-12-30T06:00:00.000Z";
const KEY = "not-a-real-key";
const DATED = "Clay evening in Hyderabad\n📅 3rd January\n⏰ 5 PM\n📍 Moss Room, Kondapur";

let serial = 1000;
const ad = (more: object = {}) => {
  serial += 1;
  return {
    ad_archive_id: String(serial),
    ad_url: `https://www.facebook.com/ads/library/?id=${serial}`,
    body: DATED,
    title: null,
    cards: [],
    link_url: null,
    page_id: "77",
    page_name: "Quiet Clay",
    page_url: "https://www.facebook.com/77/",
    start_date: "2026-12-28T08:00:00Z",
    is_active: true,
    page_likes: 4321,
    images: ["https://pictures.example.com/x.jpg"],
    ...more,
  };
};
const answer = (...ads: unknown[]) => ({ output: { ads }, raw: {}, _treg: {} });

type Reply = { status?: number; body: unknown } | Error;
/** Treg with one answer for every search, or one worked out from the search or the account. */
function treg(reply: Reply | ((asked: string, calls: string[]) => Reply), db: Database = memoryDb()) {
  const calls: string[] = [];
  const sent: { url: string; init: RequestInit }[] = [];
  const now = fixedClock(NOW);
  const reader: Reader = {
    db,
    token: KEY,
    now,
    fetch: async (url, init) => {
      const body = JSON.parse(String(init.body)) as { q?: string; username?: string };
      calls.push(body.q ?? body.username ?? "");
      sent.push({ url, init });
      const given = typeof reply === "function" ? reply(calls.at(-1) ?? "", calls) : reply;
      if (given instanceof Error) throw given;
      return new Response(typeof given.body === "string" ? given.body : JSON.stringify(given.body), { status: given.status ?? 200 });
    },
  };
  return { db, reader, now, calls, sent };
}
const search = (...ads: unknown[]) => {
  const held = treg({ body: answer(...ads) });
  return { ...held, run: () => searchAds(held.reader, "clay hyderabad") };
};
const posts = (db: Database) =>
  db.query("SELECT url, host, caption, posted_at AS postedAt, state FROM post ORDER BY url").all() as {
    url: string;
    host: string;
    caption: string;
    postedAt: string;
    state: string;
  }[];

test("one call: the search in the body, the key in a header, and no redirect followed", async () => {
  const { sent, run } = search(ad());
  await run();
  expect(sent).toHaveLength(1);
  expect(sent[0]).toMatchObject({
    url: "https://treg.to/call/treg.meta-ads.library.search:free",
    init: { method: "POST", redirect: "manual", body: '{"q":"clay hyderabad","country":"IN"}' },
  });
  expect(new Headers(sent[0]?.init.headers).get("x-treg-token")).toBe(KEY);
});

test("all searches fit in one free day", () => {
  expect(SEARCHES.length).toBeLessThan(30);
  expect(new Set(SEARCHES).size).toBe(SEARCHES.length);
});

describe("which ads wait, and who goes on the list", () => {
  test.each<[string, object, string, number]>([
    ["a day to come", {}, "queued", 1],
    ["only the page's name says the city", { body: "Clay\n📅 3rd January", page_name: "Hyderabad Clay" }, "queued", 1],
    ["only an area", { body: "Clay in Gachibowli\n📅 3rd January" }, "queued", 1],
    ["only the link", { body: "Clay\n📅 3rd January", link_url: "https://hyderabad.example.com/clay" }, "queued", 1],
    ["in Telugu", { body: "హైదరాబాద్ clay\n📅 3rd January" }, "queued", 1],
    ["another city", { body: "Clay in Pune\n📅 3rd January" }, "elsewhere", 0],
    ["a fixed deposit in the old city", { body: "FD offers, old city branch\n📅 3rd January" }, "elsewhere", 0],
    ["a token that spells an area", { body: "Clay\n📅 3rd January", link_url: "https://example.com/?token=a-uppal-b" }, "elsewhere", 0],
    ["no day", { body: "Our studio in Hyderabad is made of wood" }, "skipped", 1],
    ["a day that is over", { body: "Clay in Hyderabad\n📅 20th December", start_date: "2026-12-10T08:00:00Z" }, "skipped", 1],
    [
      "an old day of an ad that still runs",
      { body: "Clay in Hyderabad\n📅 3rd January", start_date: "2025-12-20T08:00:00Z" },
      "skipped",
      1,
    ],
    ["no words at all", { body: null, page_name: "Hyderabad Clay" }, "skipped", 1],
    ["words on its cards only", { body: null, cards: [{ body: DATED, title: "Book now", link_url: null }] }, "queued", 1],
  ])("%s", async (_, more, outcome, hosts) => {
    const { db, run } = search(ad(more));
    expect(await run()).toMatchObject({ ok: true, ads: 1, [outcome]: 1, hosts });
    expect(posts(db)).toHaveLength(outcome === "queued" ? 1 : 0);
    expect(adHosts(db)).toHaveLength(hosts);
  });

  test("what is kept: the words said once each, the page it leads to, and nothing of the pictures or likes", async () => {
    const one = ad({
      title: "Clay evening in Hyderabad",
      link_url: "https://tickets.example.com/clay?utm_source=fb&show=7&fbclid=abc&token=secretish&utm_term={{ad.name}}",
      cards: [
        { body: "Wheels for ten", title: "{{product.name}}", link_url: "https://tickets.example.com/clay?show=7" },
        { body: "Wheels for ten", title: null, link_url: null },
      ],
    });
    const { db, run } = search(one);
    await run();
    expect(posts(db)).toEqual([
      {
        url: one.ad_url,
        host: "Quiet Clay",
        caption: `${DATED}\nWheels for ten\nLink: https://tickets.example.com/clay?show=7`,
        postedAt: "2026-12-28T08:00:00.000Z",
        state: "waiting",
      },
    ]);
    expect(db.query("SELECT * FROM ad_host").all()).toEqual([
      {
        page_id: "77",
        name: "Quiet Clay",
        instagram: null,
        ad_url: one.ad_url,
        words: `${DATED} Wheels for ten`.replaceAll("\n", " "),
        found_at: NOW,
        rejected_at: null,
      },
    ]);
  });

  test("a broken ad is skipped, and the others are read", async () => {
    const { db, run } = search(
      "no ad",
      ad({ page_id: null }),
      ad({ start_date: "soon" }),
      ad({ ad_archive_id: "1/../2" }),
      ad({ cards: "x" }),
    );
    expect(await run()).toMatchObject({ ok: true, ads: 5, unreadable: 4, queued: 1 });
    expect(posts(db)).toHaveLength(1);
  });

  test("a person's no takes the advertiser away and keeps its later ads out, and can be taken back", async () => {
    const { db, run } = search(ad({ body: "Flats in Hyderabad" }));
    await run();
    expect(setAdHostRejected(db, "77", new Date(NOW))).toBe(true);
    expect(adHosts(db)).toEqual([]);
    const later = treg({ body: answer(ad()) }, db);
    expect(await searchAds(later.reader, "x")).toMatchObject({ rejected: 1, queued: 0, hosts: 0 });
    expect(adHosts(db)).toEqual([]);
    setAdHostRejected(db, "77", null);
    expect(await searchAds(later.reader, "x")).toMatchObject({ rejected: 0, queued: 1, hosts: 0 });
    expect(adHosts(db)).toHaveLength(1);
  });

  test("an account we read is not listed, and its ads still wait under its name", async () => {
    const { db, reader, run } = search(ad({ link_url: "https://instagram.com/quiet.clay" }));
    addAccounts(db, "quiet.clay", reader.now());
    expect(await run()).toMatchObject({ queued: 1, hosts: 0 });
    expect(posts(db)).toMatchObject([{ host: "quiet.clay" }]);
    expect(adHosts(db)).toEqual([]);
  });

  test("an account we read is known by its page when the next ad gives no name", async () => {
    const { db, reader, run } = search(ad({ link_url: "https://instagram.com/quiet.clay", start_date: "2026-12-29T08:00:00Z" }), ad());
    addAccounts(db, "quiet.clay", reader.now());
    expect(await run()).toMatchObject({ queued: 1, repeats: 1, hosts: 0 });
    expect(adHosts(db)).toEqual([]);
  });

  test("two pages of one account are one advertiser, listed and turned down together", async () => {
    const page = (page_id: string, body: string) => ad({ page_id, body, link_url: "https://instagram.com/quiet.clay" });
    const { db, run } = search(page("77", DATED), page("78", DATED.replace("3rd", "4th")));
    expect(await run()).toMatchObject({ queued: 2, hosts: 1 });
    expect(adHosts(db)).toMatchObject([{ pageId: "77" }]);
    setAdHostRejected(db, "77", new Date(NOW));
    expect(adHosts(db)).toEqual([]);
    // A third page, found after the no.
    const later = treg({ body: answer(page("79", DATED.replace("3rd", "5th"))) }, db);
    expect(await searchAds(later.reader, "x")).toMatchObject({ rejected: 1, queued: 0, hosts: 0 });
    expect(adHosts(db)).toEqual([]);
    setAdHostRejected(db, "79", null);
    expect(adHosts(db)).toHaveLength(1);
    // To follow it later is the newer decision.
    setAdHostRejected(db, "79", new Date(NOW));
    followAdHost(db, "79", "quiet.clay", new Date(NOW));
    expect(await searchAds(later.reader, "x")).toMatchObject({ rejected: 0, queued: 1 });
  });
});

describe("today and tomorrow in an ad", () => {
  test.each([
    // The ad began on 28 or 29 December in India.
    ["Clay in Hyderabad, join us today at 5 PM", "2026-12-29T08:00:00Z", 1],
    ["Clay in Hyderabad, join us tomorrow at 5 PM", "2026-12-28T08:00:00Z", 1],
    ["Clay in Hyderabad, join us tonight at 8 PM", "2026-12-26T08:00:00Z", 0],
    // A Friday in California can be the Saturday in India.
    ["Clay in Hyderabad, join us this Saturday at 5 PM", "2026-12-25T08:00:00Z", 1],
    // A Saturday in California can be the Sunday in India, and then "Sunday" is the next one.
    ["Clay in Hyderabad, Sunday 5 PM", "2026-12-26T08:00:00Z", 1],
  ])("%s, since %s", async (body, start_date, queued) => {
    const { db, reader, run } = search(ad({ body, start_date }));
    expect(await run()).toMatchObject({ queued, skipped: 1 - queued });
    const waiting = (await (await admin(reader)("GET", "/api/posts")).json()) as {
      waiting: { dates: unknown[]; facts: { warnings: string[] } }[];
    };
    // It waits with no day filled, and says why.
    for (const post of waiting.waiting) {
      expect(post.dates).toEqual([]);
      expect(post.facts.warnings).toHaveLength(1);
    }
    expect(posts(db)).toHaveLength(queued);
  });

  test("this Saturday is a day when the ad began earlier in the week", async () => {
    const { reader, run } = search(ad({ body: "Clay in Hyderabad, join us this Saturday at 5 PM" }));
    await run();
    expect(await (await admin(reader)("GET", "/api/posts")).json()).toMatchObject({ waiting: [{ dates: [{ day: "2027-01-02" }] }] });
  });
});

describe("an ad that names another city", () => {
  const read = async (body: string) => {
    const { reader, run } = search(ad({ body }));
    expect(await run()).toMatchObject({ queued: 1 });
    const { waiting } = (await (await admin(reader)("GET", "/api/posts")).json()) as {
      waiting: { dates: { day: string; startsAt: string | null }[]; facts: { warnings: string[] } }[];
    };
    return {
      days: waiting.flatMap((post) => post.dates.map((date) => [date.day, date.startsAt])),
      told: waiting[0]?.facts.warnings.some((warning) => warning.includes("another city")),
    };
  };
  test.each<[string, string, [string, string | null][]]>([
    ["a tour on one line", "Comedy tour: Mumbai 2nd January, Hyderabad 9th January, Pune 10th January", []],
    [
      "a tour with a line for each",
      "Comedy tour\nMumbai 2nd January\nHyderabad 9th January\nPune 10th January\n8 PM",
      [["2027-01-09", null]],
    ],
    ["a tour with the cities on other lines", "📅 2nd January\n📍 Mumbai\n📅 9th January\n📍 Hyderabad", []],
    ["the other city's day alone", "Mumbai, 2nd January. Hyderabad soon", [["2027-01-02", null]]],
    ["the other city's line alone", "Comedy in Hyderabad soon\nMumbai 2nd January", []],
    ["an act from there", "A Mumbai act in Hyderabad on 2nd January, 8 PM", [["2027-01-02", "2027-01-02T14:30:00.000Z"]]],
    ["weavers from there", "Weavers from Kolkata\nHyderabad\n📅 2nd January\n⏰ 11 AM", [["2027-01-02", "2027-01-02T05:30:00.000Z"]]],
  ])("%s", async (_, body, days) => {
    expect(await read(body)).toEqual({ days, told: true });
  });
});

describe("repeats", () => {
  test("the same words in more ads of a page wait once, with another headline and another link too", async () => {
    const { db, run } = search(
      ad(),
      ad({ title: "Book now", start_date: "2026-12-29T08:00:00Z", link_url: "https://a.example.com/clay" }),
      ad({ title: "A better headline", link_url: "https://b.example.com/clay" }),
      // Another page that says the same is another host.
      ad({ page_id: "78", page_name: "Fern Hall" }),
    );
    expect(await run()).toMatchObject({ queued: 2, repeats: 2, hosts: 2 });
    expect(
      posts(db)
        .map((post) => post.host)
        .sort(),
    ).toEqual(["Fern Hall", "Quiet Clay"]);
  });

  test.each([
    ["another day", DATED.replace("3rd", "4th")],
    ["another time", DATED.replace("5 PM", "6 PM")],
    ["another place", DATED.replace("Moss Room", "Fern Hall")],
  ])("%s is not a repeat", async (_, body) => {
    expect(await search(ad(), ad({ body })).run()).toMatchObject({ queued: 2, repeats: 0 });
  });

  test("a page name with an accented capital, in the queue and once approved", async () => {
    const page = { page_name: "CAFÉ Kiln" };
    const { db, reader, run } = search(ad(page), ad({ ...page, title: "Book now" }));
    expect(await run()).toMatchObject({ queued: 1, repeats: 1 });
    approve(db);
    const later = treg({ body: answer(ad({ ...page, body: `Last seats!\n${DATED}` })) }, reader.db);
    expect(await searchAds(later.reader, "x")).toMatchObject({ queued: 0, repeats: 1 });
  });

  const POST = {
    rows: [
      {
        url: "https://www.instagram.com/p/Clay1/",
        owner: "quiet.clay",
        taken_at: "2026-12-29T08:00:00Z",
        caption: `Make a bowl!\n${DATED}`,
      },
    ],
  };
  const approve = (db: Database) => db.exec(`UPDATE post SET state = 'approved', decided_at = '${NOW}'`);

  test("an ad for an event made from the host's post, once a person approved it", async () => {
    const { db, reader } = treg((asked) => ({
      body: asked === "quiet.clay" ? POST : answer(ad({ link_url: "https://instagram.com/quiet.clay" })),
    }));
    addAccounts(db, "quiet.clay", reader.now());
    await readAccount(reader, "quiet.clay");
    approve(db);
    expect(await searchAds(reader, "clay")).toMatchObject({ queued: 0, repeats: 1 });
  });

  test("a post about an event made from the ad of a page whose Instagram name a person typed", async () => {
    const { db, reader } = treg((asked) => ({ body: asked === "quiet.clay" ? POST : answer(ad()) }));
    await searchAds(reader, "clay");
    approve(db);
    expect(followAdHost(db, "77", "quiet.clay", reader.now())).toEqual({ name: "quiet.clay" });
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 0, repeats: 1 });
  });
});

describe("the advertiser's Instagram name", () => {
  test.each<[string, object, string | null]>([
    ["the address of the page", { page_url: "https://www.instagram.com/_u/Quiet.Clay" }, "quiet.clay"],
    ["the link", { link_url: "http://instagram.com/quietclay.hyd?igsh=1" }, "quietclay.hyd"],
    ["a card's link", { cards: [{ body: null, title: null, link_url: "https://www.instagram.com/the_quiet_clay/" }] }, "the_quiet_clay"],
    ["the text", { body: "Clay in Hyderabad. Follow @quiet_clay_hyd!" }, "quiet_clay_hyd"],
    ["a profile link in the text", { body: "Clay in Hyderabad: https://www.instagram.com/quiet.clay." }, "quiet.clay"],
    [
      "the first word of a long name and one more",
      { page_name: "Brindle - Art, Workshops and Gifts", link_url: "https://instagram.com/brindle.workshop" },
      "brindle.workshop",
    ],
    ["a one-word page with the city", { page_name: "Aura", link_url: "https://instagram.com/aurahyd" }, "aurahyd"],
    ["a one-word page with another word", { page_name: "Aura", link_url: "https://instagram.com/the_aura_yoga" }, "the_aura_yoga"],
    ["a one-word page inside a word", { page_name: "Aura", link_url: "https://instagram.com/restauranthyd" }, null],
    ["a one-word page that starts a word", { page_name: "Aura", link_url: "https://instagram.com/aurangabad.food" }, null],
    ["words of the page and of others", { page_name: "Studio Art Events", link_url: "https://instagram.com/studioeventsmumbai" }, null],
    // An ad run with another account carries that account's name.
    ["the page of a partner", { page_url: "https://www.instagram.com/_u/city.tickets" }, null],
    ["a guest and a venue in the text", { body: "Clay in Hyderabad with @a.guest at @moss.room" }, null],
    ["a fan of the page in the text", { body: "Clay in Hyderabad, photo by @quiet.clay.fan" }, null],
    ["an email", { body: `Clay in Hyderabad, write to ${["us", "quiet.clay"].join("@")}` }, null],
    ["a page that is only the city", { page_name: "Hyderabad", link_url: "https://instagram.com/hyderabad.food" }, null],
    ["no account in the link", { link_url: "https://www.instagram.com/" }, null],
    ["a post", { link_url: "https://www.instagram.com/p/Clay1/" }, null],
    ["another site", { link_url: "https://example.com/instagram.com/quiet.clay" }, null],
    ["no address of the page", { page_url: null }, null],
  ])("%s", async (_, more, want) => {
    const { db, run } = search(ad(more));
    await run();
    expect(adHosts(db)[0]?.instagram).toBe(want);
    expect(posts(db).every((post) => post.host === (want ?? adHosts(db)[0]?.name))).toBe(true);
  });

  test("a later ad can give the name, and none changes it", async () => {
    const link = (name: string) => ad({ link_url: `https://instagram.com/${name}` });
    const { db, run } = search(ad());
    await run();
    await searchAds(treg({ body: answer(link("quiet.clay")) }, db).reader, "x");
    await searchAds(treg({ body: answer(link("quiet.clay.two")) }, db).reader, "x");
    expect(adHosts(db)).toMatchObject([{ instagram: "quiet.clay" }]);
  });
});

describe("where the form's link starts", () => {
  const phone = indianMobile().slice(1);
  const chat = (number: string) => `https://api.whatsapp.com/send?phone=${number}&token=abc.def`;
  test.each<[string, object, string]>([
    ["a page", { link_url: "https://moss.example.com/clay?utm_medium=x#top" }, "https://moss.example.com/clay"],
    ["a chat with a number", { link_url: chat(phone) }, `https://wa.me/${phone}`],
    [
      "a page before a chat",
      { link_url: chat(phone), cards: [{ link_url: "https://moss.example.com/clay" }] },
      "https://moss.example.com/clay",
    ],
    ["a chat with no number", { link_url: "https://api.whatsapp.com/send" }, ""],
    ["a chat with a number that is not Indian", { link_url: chat("12025550100") }, ""],
    ["fb.me", { link_url: "http://fb.me/" }, ""],
    ["bare Instagram", { link_url: "https://www.instagram.com/" }, ""],
    ["a page without https", { link_url: "http://moss.example.com/clay" }, ""],
    ["two pages", { cards: [{ link_url: "https://a.example.com/1" }, { link_url: "https://a.example.com/2" }] }, ""],
    ["its own account", { link_url: "https://instagram.com/quiet.clay" }, "https://www.instagram.com/quiet.clay/"],
    ["no link", {}, ""],
  ])("%s", async (_, more, link) => {
    const { reader, run } = search(ad(more));
    await run();
    expect(await (await admin(reader)("GET", "/api/posts")).json()).toMatchObject({ waiting: [{ isAd: true, link }] });
  });
});

describe("the weekly run", () => {
  const run = async (reader: Reader) => {
    const log: string[] = [];
    return { ...(await searchDueAds(reader, (line) => log.push(line))), log };
  };

  test("each search has a line, and a total ends the log", async () => {
    const { reader } = treg({ body: answer(ad()) });
    const { ok, log } = await run(reader);
    expect(ok).toBe(true);
    expect(log).toHaveLength(SEARCHES.length + 1);
    expect(log[0]).toBe(
      `${SEARCHES[0]}: ads=1 new=1 known=0 repeats=0 no_day_to_come=0 elsewhere=0 not_for_us=0 unreadable=0 new_advertisers=1`,
    );
    expect(log.at(-1)).toBe(
      `Did ${SEARCHES.length} of ${SEARCHES.length} searches: ${SEARCHES.length} ads, 1 new posts to review, 1 new advertisers.`,
    );
  });

  test("a search that worked is done again after 6 days, and one that failed the next time", async () => {
    const { reader, now, calls } = treg((asked, all) =>
      asked === SEARCHES[1] && all.length < 5 ? { status: 400, body: "" } : { body: answer() },
    );
    await run(reader);
    expect(calls).toHaveLength(SEARCHES.length);
    expect(failedSearches(reader.db)).toEqual([{ query: SEARCHES[1] as string, failure: "Treg could not read it (HTTP 400)." }]);
    calls.length = 5;
    now.advance(86_400_000);
    await run(reader);
    expect(calls.slice(5)).toEqual([SEARCHES[1] as string]);
    expect(failedSearches(reader.db)).toEqual([]);
    now.advance(5 * 86_400_000 - 1);
    calls.length = 0;
    expect(await run(reader)).toMatchObject({ ok: true });
    expect(calls).toEqual([]);
    now.advance(1);
    await run(reader);
    expect(calls).toHaveLength(SEARCHES.length - 1);
  });

  test.each<[string, Reply, string]>([
    ["another form", { body: { ads: [] } }, "a form we do not know"],
    ["ads of another form", { body: answer({ id: 1 }) }, "a form we do not know"],
    ["no JSON", { body: "<html>upstream-words</html>" }, "a form we do not know"],
    ["a server that is down", { status: 503, body: "upstream-words" }, "HTTP 503"],
    ["no network", new Error(`bad header ${KEY}`), "could not be reached"],
    ["a timeout", new DOMException("upstream-words", "TimeoutError"), "took too long"],
  ])("%s is said in our own words, and the next search runs", async (_, bad, words) => {
    const { reader, db } = treg((asked) => (asked === SEARCHES[0] ? bad : { body: answer(ad()) }));
    const { ok, log } = await run(reader);
    expect(ok).toBe(true);
    expect(log[0]).toContain(words);
    expect(log[1]).toContain("new=1");
    const tables = ["ad_search", "ad_host", "post"].map((table) => db.query(`SELECT * FROM ${table}`).all());
    for (const secret of [KEY, "upstream-words"]) expect(JSON.stringify([log, tables])).not.toContain(secret);
  });

  test.each([401, 402, 403, 429])("HTTP %d stops the run, and the rest wait for the next one", async (status) => {
    const { reader, calls } = treg((asked) => (asked === SEARCHES[2] ? { status, body: "" } : { body: answer() }));
    const { ok, log } = await run(reader);
    expect(ok).toBe(false);
    expect(calls).toHaveLength(3);
    expect(log.at(-1)).toContain(`Stopped after 2 of ${SEARCHES.length} searches`);
  });

  test("with no searches at all the run is well, and an old failure is not told", async () => {
    const { reader } = treg({ status: 429, body: "" });
    await run(reader);
    expect(failedSearches(reader.db)).toHaveLength(1);
    const all = SEARCHES.splice(0);
    try {
      expect(await run(reader)).toMatchObject({ ok: true });
      expect(failedSearches(reader.db)).toEqual([]);
    } finally {
      SEARCHES.push(...all);
    }
  });

  test("a run in which every search failed is not well", async () => {
    expect(await run(treg({ status: 400, body: "" }).reader)).toMatchObject({ ok: false });
  });
});

describe("read-posts", () => {
  /** The command with a stand-in for the network: `accounts` and `searches` are the status that each kind of call gets. */
  function readPosts(accounts: number, searches: number, ...flags: string[]) {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "read-posts-"));
    const dbPath = path.join(dir, "db.sqlite");
    const db = openDb(dbPath);
    migrate(db);
    addAccounts(db, "quiet.clay", new Date(NOW));
    db.close();
    const stub = path.join(dir, "stub.ts");
    fs.writeFileSync(
      stub,
      `globalThis.fetch = async (url) => String(url).includes("instagram")
        ? new Response(JSON.stringify({ rows: [{ url: "https://www.instagram.com/p/a/", taken_at: "${NOW}" }] }), { status: ${accounts} })
        : new Response(JSON.stringify({ output: { ads: [] } }), { status: ${searches} });`,
    );
    const { exitCode, stdout } = Bun.spawnSync(["bun", "--preload", stub, "src/cli.ts", "read-posts", "--db", dbPath, ...flags], {
      env: { ...process.env, TREG_TOKEN: KEY },
    });
    fs.rmSync(dir, { recursive: true });
    const out = stdout.toString();
    expect(out).not.toContain(KEY);
    return { exitCode, account: /quiet\.clay|accounts,/.test(out), searches: /(?:Did|Stopped after) \d+ of \d+ searches/.exec(out)?.[0] };
  }
  const all = `Did ${SEARCHES.length} of ${SEARCHES.length} searches`;

  test("the accounts, then the searches, and neither changes how the other ends", () => {
    expect(readPosts(200, 200)).toEqual({ exitCode: 0, account: true, searches: all });
    expect(readPosts(200, 429)).toEqual({ exitCode: 0, account: true, searches: `Stopped after 0 of ${SEARCHES.length} searches` });
    expect(readPosts(402, 200)).toEqual({ exitCode: 1, account: true, searches: all });
  });

  test("--ads-only reads no account, and ends as the searches did", () => {
    expect(readPosts(500, 200, "--ads-only")).toEqual({ exitCode: 0, account: false, searches: all });
    expect(readPosts(200, 401, "--ads-only")).toMatchObject({ exitCode: 1, account: false });
  });
});

const admin =
  ({ db, fetch, now }: Reader) =>
  (method: string, route: string, body?: unknown) =>
    apiResponse(
      { read: db, write: db, agentRunsDir: "/nonexistent", now, fetch, tregToken: KEY, startRun: () => ({ runId: "r", logPath: "x" }) },
      new Request(`http://127.0.0.1:3001${route}`, {
        method,
        ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
      }),
    );

describe("the admin's list", () => {
  test("those with an Instagram name come first, then the newest, and a failed search is told", async () => {
    const { reader, now } = search(ad(), ad({ page_id: "78", page_name: "Fern Hall", link_url: "https://instagram.com/fern.hall" }));
    await searchAds(reader, "x");
    now.advance(1000);
    await searchAds(treg({ body: answer(ad({ page_id: "79", page_name: "Moss Room" })) }, reader.db).reader, "y");
    reader.db.exec(`UPDATE ad_host SET found_at = '2026-12-31T00:00:00.000Z' WHERE page_id = '79'`);
    const failing = SEARCHES[0] as string;
    await searchAds(treg({ status: 429, body: "" }, reader.db).reader, failing);
    const body = await (await admin(reader)("GET", "/api/ad-hosts")).json();
    expect(body).toMatchObject({
      hosts: [
        { pageId: "78", name: "Fern Hall", instagram: "fern.hall" },
        { pageId: "79", name: "Moss Room", instagram: null },
        { pageId: "77", name: "Quiet Clay", instagram: null, words: DATED.replaceAll("\n", " ") },
      ],
      failed: [{ query: failing, failure: "Treg says that we asked too often. Try again later." }],
    });
  });

  test("Follow takes a name or a profile link, adds the account and takes the row away", async () => {
    const { reader, run, db } = search(ad());
    await run();
    const call = admin(reader);
    for (const instagram of ["two names", "https://www.instagram.com/p/Clay1/", "no!"])
      expect((await call("POST", "/api/ad-hosts/77/follow", { instagram })).status).toBe(400);
    expect((await call("POST", "/api/ad-hosts/77/follow", {})).status).toBe(400);
    expect((await call("POST", "/api/ad-hosts/1/follow", { instagram: "quiet.clay" })).status).toBe(404);
    expect(instagramAccounts(db)).toEqual([]);
    const answered = await call("POST", "/api/ad-hosts/77/follow", { instagram: "https://www.instagram.com/Quiet.Clay/?hl=en" });
    expect([answered.status, await answered.json()]).toEqual([200, { name: "quiet.clay" }]);
    expect(instagramAccounts(db).map((account) => account.name)).toEqual(["quiet.clay"]);
    expect(await (await call("GET", "/api/ad-hosts")).json()).toMatchObject({ hosts: [] });
    // The account is no longer read, so the row is back, with the name.
    await call("DELETE", "/api/instagram-accounts/quiet.clay");
    expect(await (await call("GET", "/api/ad-hosts")).json()).toMatchObject({ hosts: [{ instagram: "quiet.clay" }] });
  });

  test("a wrong name is corrected by following another one", async () => {
    const { reader, run, db } = search(ad());
    await run();
    const call = admin(reader);
    await call("POST", "/api/ad-hosts/77/follow", { instagram: "quiet.clayy" });
    await call("DELETE", "/api/instagram-accounts/quiet.clayy");
    await call("POST", "/api/ad-hosts/77/follow", { instagram: "quiet.clay" });
    expect(instagramAccounts(db).map((account) => account.name)).toEqual(["quiet.clay"]);
    expect(await searchAds(treg({ body: answer(ad({ body: DATED.replace("3rd", "4th") })) }, db).reader, "x")).toMatchObject({ queued: 1 });
    expect(posts(db).map((post) => post.host)).toEqual(["Quiet Clay", "quiet.clay"]);
  });

  test("Not for us takes the advertiser's waiting ads along, and the undo brings them back", async () => {
    const { reader, run, db } = search(ad(), ad({ page_id: "78", page_name: "Fern Hall" }));
    await run();
    // An Instagram post of a host with that name is not an ad.
    db.exec(`INSERT INTO post (id, url, host, caption, posted_at, state, created_at)
      VALUES ('p', 'https://www.instagram.com/p/Clay1/', 'Quiet Clay', '', '${NOW}', 'waiting', '${NOW}')`);
    const call = admin(reader);
    const waiting = async () =>
      ((await (await call("GET", "/api/posts")).json()) as { waiting: { host: string; isAd: boolean }[] }).waiting
        .map((post) => `${post.host} ${post.isAd}`)
        .sort();
    expect(await waiting()).toEqual(["Fern Hall true", "Quiet Clay false", "Quiet Clay true"]);
    await call("POST", "/api/ad-hosts/77/reject");
    expect(await waiting()).toEqual(["Fern Hall true", "Quiet Clay false"]);
    await call("POST", "/api/ad-hosts/77/restore");
    expect(await waiting()).toHaveLength(3);
  });

  test("Not for us and its undo", async () => {
    const { reader, run } = search(ad());
    await run();
    const call = admin(reader);
    const left = async () => ((await (await call("GET", "/api/ad-hosts")).json()) as { hosts: unknown[] }).hosts.length;
    expect((await call("POST", "/api/ad-hosts/77/reject")).status).toBe(200);
    expect(await left()).toBe(0);
    expect((await call("POST", "/api/ad-hosts/77/restore")).status).toBe(200);
    expect(await left()).toBe(1);
    expect((await call("POST", "/api/ad-hosts/1/reject")).status).toBe(404);
  });
});
