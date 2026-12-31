import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { approvePostAction, rejectPostAction } from "../src/admin/posts.js";
import { sweepRows } from "../src/app-api/housekeeping.js";
import { hostPostResponse } from "../src/app-api/index.js";
import { isSent, postsByHost } from "../src/ingestion/posts.js";
import { istCalendarDate } from "../src/utils/time.js";
import { hostPostPage, siteResponse } from "../src/web/index.js";
import { freshIp, testApp } from "./appHelpers.js";

// Every host, place and event here is made up. The clock says Tuesday, 27 October 2026, 11:30 in India.
const WORDS = "The Paper Lantern Night\n📅 Saturday, 7 November\n⏰ 7 PM to 10 PM\n📍 Juniper Room, Banjara Hills\n₹250 per person";
const FORM = {
  words: WORDS,
  link: "https://www.instagram.com/p/Lantern01/?igsh=q",
  host: "@paper.lantern",
  find_us: "The long table by the lamp",
  comes_alone: "Someone says hello at the door",
};
const EVENT = {
  title: "The Paper Lantern Night",
  startsAt: "2026-11-07T19:00",
  endsAt: null,
  venue: "Juniper Room",
  address: "Banjara Hills",
  category: "community",
  priceInr: 250,
  host: "Paper Lantern",
  link: "@paper.lantern",
  description: "",
};
const BROWSER = "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36";
const PATH = "/list-your-event";

const plain = (html: string) => html.replaceAll("&#x27;", "'").replaceAll("&quot;", '"').replaceAll("&amp;", "&");
const count = (db: Database, table = "post") => (db.query(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

async function site() {
  const t = await testApp();
  const answer = async (path: string, init: RequestInit = {}, ip = freshIp()) => {
    const request = new Request(`http://localhost${path}`, {
      ...init,
      headers: { "x-forwarded-for": ip, "user-agent": BROWSER, "sec-fetch-site": "same-origin", ...init.headers },
    });
    const response = await hostPostResponse(t.app, request, "127.0.0.1", (view, status) =>
      hostPostPage(t.db, request, view, status, t.clock, null),
    );
    return { status: response.status, headers: response.headers, html: plain(await response.text()) };
  };
  const post = (fields: Record<string, string>, ip?: string, headers: Record<string, string> = {}) =>
    answer(PATH, { method: "POST", body: new URLSearchParams(fields), headers }, ip);
  const read = (change: Record<string, string> = {}, ip?: string) => post({ ...FORM, do: "read", ...change }, ip);
  const send = (change: Record<string, string> = {}, ip?: string) =>
    post({ ...FORM, do: "send", runs_it: "yes", code: crypto.randomUUID(), read_on: istCalendarDate(t.clock()), ...change }, ip);
  /** Sends one and answers its post and the address of its private page. */
  const sent = async (change: Record<string, string> = {}) => {
    const { status, headers } = await send(change);
    expect(status).toBe(303);
    const { id } = t.db.query("SELECT post_id AS id FROM post_sent ORDER BY post_id DESC").get() as { id: string };
    return { id, page: headers.get("location") as string };
  };
  return { ...t, answer, post, read, send, sent };
}

const codeIn = (html: string) => /name="code" value="([^"]+)"/.exec(html)?.[1];
/** The text of the card with what we read. */
const card = (html: string) =>
  (/<article class="card read">(.*?)<\/article>/s.exec(html)?.[1] ?? "")
    .replace(/<[^>]+>/g, " ")
    .replace(/\s+/g, " ")
    .trim();

describe("the form", () => {
  test("is empty, open to search, and the first button reads", async () => {
    const { answer } = await site();
    const { status, headers, html } = await answer(PATH);
    expect(status).toBe(200);
    expect(headers.get("cache-control")).toBeNull();
    expect(headers.get("x-robots-tag")).toBeNull();
    expect(headers.get("referrer-policy")).toBe("strict-origin");
    expect(html).toContain('property="og:url" content="http://localhost/list-your-event"');
    expect(html).not.toContain('value="send"');
    expect(card(html)).toBe("");
  });

  test("reading shows the facts as a card, keeps what was typed and stores nothing", async () => {
    const { read, db, alerts } = await site();
    const { status, headers, html } = await read();
    expect(status).toBe(200);
    expect([headers.get("cache-control"), headers.get("x-robots-tag")]).toEqual(["no-store", "noindex"]);
    expect(card(html)).toBe("The Paper Lantern Night Sat, 7 Nov, 7:00 PM · Juniper Room, Banjara Hills · ₹250");
    for (const value of Object.values(FORM)) expect(html).toContain(value);
    expect(codeIn(html)).toMatch(/^[0-9a-f-]{36}$/);
    expect(html.indexOf('value="read"')).toBeLessThan(html.indexOf('value="send"'));
    expect(count(db)).toBe(0);
    expect(alerts.sent).toEqual([]);
    // Correcting the words keeps the code, so one host's post stays one post.
    expect(codeIn((await read({ code: codeIn(html) as string })).html)).toBe(codeIn(html));
  });

  test("Windows line ends give the same facts", async () => {
    const { read } = await site();
    expect(card((await read({ words: WORDS.replaceAll("\n", "\r\n") })).html)).toBe(card((await read()).html));
  });

  test("says what is missing, what is over, and when the day counts from today", async () => {
    const { read } = await site();
    const said = async (words: string) => card((await read({ words })).html);
    expect(await said("The Quiet Walk\nJoin us tomorrow at 7 AM\n📍 Fern Park")).toBe(
      "The Quiet Walk Wed, 28 Oct, 7:00 AM · Fern Park We could not find the price. Add it to your words. Check the day. We count from today.",
    );
    expect(await said("The Quiet Walk\n📅 3 October\n⏰ 7 AM\n📍 Fern Park\nFree entry")).toBe(
      "The Quiet Walk Sat, 3 Oct · Fern Park · Free That day is over. If you mean one still to come, add the year.",
    );
    // More than 200 days ahead, so the reader takes it for the one that has been.
    expect(await said("The Quiet Walk\n📅 7 June\n⏰ 7 AM\n📍 Fern Park\nFree entry")).toContain("add the year.");
    expect(await said("The Quiet Walk\n📅 7 June 2027\n⏰ 7 AM\n📍 Fern Park\nFree entry")).toBe(
      "The Quiet Walk Mon, 7 Jun, 7:00 AM · Fern Park · Free",
    );
    expect(await said("The Quiet Walk\n📅 3 October 2026\n⏰ 7 AM\n📍 Fern Park\nFree entry")).toBe(
      "The Quiet Walk Sat, 3 Oct · Fern Park · Free That day is over.",
    );
    // The time is in the words, so only the day is asked for.
    expect(await said("The Quiet Walk\nEvery Saturday, 7 AM\n📍 Fern Park\nFree entry")).toBe(
      "The Quiet Walk Fern Park · Free We could not find the day. Add it to your words. Write the day as a date, like 17 October.",
    );
    // It began two and a half hours ago.
    expect(await said("The Quiet Walk\n📅 27 October\n⏰ 9 AM\n📍 Fern Park\nFree entry")).toContain(
      "9:00 AM · Fern Park · Free That day is over.",
    );
    expect(await said("The Quiet Walk\n📅 7 November and 14 November\n⏰ 7 AM\n📍 Fern Park\nFree entry")).toBe(
      "The Quiet Walk Sat, 7 Nov, 7:00 AM Sat, 14 Nov, 7:00 AM Fern Park · Free",
    );
    const telugu = await said("కథల సాయంత్రం\nఅందరూ రండి");
    expect(telugu).toContain(
      "We could not find the day, the place and the price. Add them to your words. Write the day as a date, like 17 October.",
    );
    expect(telugu).toContain("Our reader knows English only. Add one line in English, or just send it.");
  });

  test("a fault redraws the page with everything typed, the message by its field, and stores nothing", async () => {
    const { read, send, db } = await site();
    for (const link of [
      "http://example.com/p",
      "https://user:pass@example.com/p",
      "https://localhost/p",
      "https://10.0.0.1/p",
      "https://example.com:81/",
      "some post",
    ]) {
      const { status, html } = await send({ link });
      expect([link, status]).toEqual([link, 422]);
      expect(html).toContain('aria-describedby="link-hint link-error" aria-invalid="true"');
      expect(html).toContain('<p class="fault" id="link-error">Paste the whole link, starting with https://</p>');
      expect(html).toContain('href="#link"');
      expect(html).toContain(link);
      expect(html).toContain(WORDS);
    }
    const unticked = await send({ runs_it: "" });
    expect(unticked.status).toBe(422);
    expect(unticked.html).toContain('id="runs_it-error"');
    expect(card(unticked.html)).toContain("The Paper Lantern Night"); // the tick and the button to send stand by the card
    for (const change of <Record<string, string>[]>[{ extra: "1" }, { code: "mine" }, { do: "publish" }]) {
      const { status, html } = await send(change);
      expect(status).toBe(422);
      expect(html).toContain("Something in the form was not right.");
      expect(html).toContain(WORDS);
    }
    expect((await read({ words: "x".repeat(2201) })).html).toContain("Keep it under 2,200 characters.");
    expect((await read({ words: "x".repeat(70_000) })).status).toBe(413);
    expect(count(db)).toBe(0);
  });

  test("a script tag in any field comes out escaped, on the form and on the private page", async () => {
    const t = await site();
    const tag = "<script>alert(1)</script>";
    const fields = {
      words: `${tag}\n${WORDS}`,
      host: tag,
      find_us: tag,
      comes_alone: tag,
      link: "https://example.com/</textarea><script>alert(1)</script>",
    };
    const raw = async (path: string, init: RequestInit) => {
      const request = new Request(`http://localhost${path}`, {
        ...init,
        headers: { "user-agent": BROWSER, "sec-fetch-site": "same-origin" },
      });
      const response = await hostPostResponse(t.app, request, "127.0.0.1", (view, status) =>
        hostPostPage(t.db, request, view, status, t.clock, null),
      );
      return response.text();
    };
    const form = await raw(PATH, { method: "POST", body: new URLSearchParams({ ...fields, do: "read" }) });
    const { page } = await t.sent(fields);
    for (const html of [form, await raw(page, {})]) {
      expect(html).toContain("&lt;script&gt;alert(1)");
      expect(html).not.toContain("<script>alert(1)");
      expect(html).not.toContain("</textarea><script>");
    }
  });
});

describe("sending", () => {
  test("after midnight a day that counts from today is shown again before it is stored", async () => {
    const { read, send, clock, db } = await site();
    const tomorrow = "The Quiet Walk\nJoin us tomorrow at 7 AM\n📍 Fern Park\nFree entry";
    const readOn = (html: string) => /name="read_on" value="([^"]+)"/.exec(html)?.[1] as string;
    const first = readOn((await read({ words: tomorrow })).html);
    clock.advance(24 * 60 * 60 * 1000);
    const late = await send({ words: tomorrow, read_on: first });
    expect(late.status).toBe(422);
    expect(late.html).toContain("It is a new day since we read this");
    expect(card(late.html)).toContain("Thu, 29 Oct, 7:00 AM");
    expect(count(db)).toBe(0);
    expect((await send({ words: tomorrow, read_on: readOn(late.html) })).status).toBe(303);
    // A printed date is the same day whenever it is sent.
    expect((await send({ read_on: first })).status).toBe(303);
  });

  test("stores the words and the answers, tells the operator, and leads to the private page", async () => {
    const { sent, send, db, alerts, clock } = await site();
    const code = crypto.randomUUID();
    const { id, page } = await sent({ code });
    expect(page).toBe(`${PATH}/${code}`);
    const row = db.query("SELECT url, host, caption, posted_at AS postedAt, state FROM post WHERE id = ?").get(id) as { url: string };
    expect(row).toEqual({
      url: `https://www.instagram.com/p/Lantern01/#sent-${code}`,
      host: "@paper.lantern",
      caption: WORDS,
      postedAt: clock().toISOString(),
      state: "waiting",
    } as typeof row);
    expect(isSent(row)).toBe(true);
    expect(db.query("SELECT code, find_us, comes_alone FROM post_sent").get()).toEqual({
      code,
      find_us: FORM.find_us,
      comes_alone: FORM.comes_alone,
    });
    expect(alerts.sent).toEqual([{ kind: "host_post", text: "a host sent an event to review" }]);
    // A second press, with other words even.
    const again = await send({ code, words: "Something else" });
    expect([again.status, again.headers.get("location")]).toEqual([303, page]);
    expect([count(db), count(db, "post_sent"), alerts.sent.length]).toEqual([1, 1, 1]);
  });

  test("only from our own page, only from a person, and a filled trap stores nothing", async () => {
    const { post, answer, db } = await site();
    const fields = { ...FORM, do: "send", runs_it: "yes", code: crypto.randomUUID() };
    for (const headers of <Record<string, string>[]>[
      { "sec-fetch-site": "cross-site" },
      { "sec-fetch-site": "none" },
      { "user-agent": "curl/8.0" },
    ])
      expect((await post(fields, undefined, headers)).status).toBe(403);
    const trapped = await post({ ...fields, company_url: "https://example.com" });
    expect(trapped.status).toBe(200);
    expect(trapped.html).toContain("We've got it");
    expect(count(db)).toBe(0);
    expect((await answer(PATH, { method: "DELETE" })).status).toBe(405);
    expect((await answer(`${PATH}/x`, { method: "POST" })).status).toBe(405);
  });

  test("each limit answers 429 with the text kept, by address and in all", async () => {
    const byAddress = await site();
    const ip = freshIp();
    for (let i = 0; i < 30; i += 1) expect((await byAddress.read({}, ip)).status).toBe(200);
    const refused = await byAddress.read({}, ip);
    expect(refused.status).toBe(429);
    expect(refused.html).toContain("Too many posts just now. Please try again later, or write to us.");
    expect(refused.html).toContain(WORDS);
    expect(/<div class="card summary".*?<\/div>/s.exec(refused.html)?.[0]).toContain('href="mailto:');
    expect(Number(refused.headers.get("retry-after"))).toBeGreaterThan(0);
    for (let i = 0; i < 90; i += 1) expect((await byAddress.read()).status).toBe(200);
    expect((await byAddress.read()).status).toBe(429);

    const sending = await site();
    for (let i = 0; i < 10; i += 1) expect((await sending.send({}, ip)).status).toBe(303);
    const full = await sending.send({}, ip);
    expect([full.status, full.html.includes(WORDS)]).toEqual([429, true]);
    for (let i = 0; i < 50; i += 1) expect((await sending.send()).status).toBe(303);
    expect((await sending.send()).status).toBe(429);
    // The next day there is room for 40 more, until a hundred wait.
    sending.clock.advance(24 * 60 * 60 * 1000);
    for (let i = 0; i < 40; i += 1) expect((await sending.send()).status).toBe(303);
    expect((await sending.send()).status).toBe(429);
    expect(count(sending.db)).toBe(100);
  });

  test("a locked database is a 503 with the text kept, and another failure a 500 the operator hears of", async () => {
    const { app, send, alerts, logs } = await site();
    const real = app.db;
    const failing = (error: Error) =>
      new Proxy(real, {
        get: () => () => {
          throw error;
        },
      });
    app.db = failing(Object.assign(new Error("database is locked"), { name: "SQLiteError", code: "SQLITE_BUSY" }));
    const busy = await send();
    expect([busy.status, busy.html.includes(WORDS), busy.headers.get("retry-after")]).toEqual([503, true, "2"]);
    expect(alerts.sent).toEqual([]);
    app.db = failing(new Error(WORDS));
    expect((await send()).status).toBe(500);
    expect(alerts.sent).toHaveLength(1);
    expect(JSON.stringify([alerts.sent, logs])).not.toContain("Lantern");
  });

  test("no log line holds a code or a field", async () => {
    const { sent, answer, read, logs } = await site();
    const { page } = await sent();
    await answer(page);
    await read();
    expect(logs.map((entry) => [entry.method, entry.route, entry.status])).toEqual([
      ["POST", PATH, 303],
      ["GET", `${PATH}/:code`, 200],
      ["POST", PATH, 200],
    ]);
    const text = JSON.stringify(logs);
    for (const value of [page.split("/").at(-1) as string, "Lantern", "lamp"]) expect(text).not.toContain(value);
  });
});

describe("the private page", () => {
  test("waits, then shows the event, then says that it is not listed", async () => {
    const { sent, answer, db, clock } = await site();
    const { id, page } = await sent();
    const waiting = await answer(page);
    expect([waiting.status, waiting.headers.get("x-robots-tag"), waiting.headers.get("cache-control")]).toEqual([
      200,
      "noindex",
      "no-store",
    ]);
    expect(waiting.html).toContain("We've got it");
    expect(waiting.html).toContain(`http://localhost${page}`);
    for (const value of [WORDS, FORM.find_us, FORM.comes_alone, "https://www.instagram.com/p/Lantern01/<"])
      expect(waiting.html).toContain(value);

    // It shows the card while the post still waits for another date.
    const made = approvePostAction(db, id, { ...EVENT, keepWaiting: true }, clock());
    const listed = await answer(page);
    expect(listed.html).toContain("Your event is listed");
    expect(listed.html).toContain(`href="/e/${made.eventId}"`);
    expect(listed.html).toContain("Send your next date");
    expect(listed.html).not.toContain(FORM.comes_alone);

    db.query("UPDATE post SET state = 'approved', decided_at = created_at").run();
    clock.set(new Date("2026-11-07T15:00:00.000Z")); // the evening of the event
    expect((await answer(page)).html).toContain("Your event is listed");
    // It stays in listable_event for its own page, and has nothing left to share here.
    clock.set(new Date("2026-11-09T00:00:00.000Z"));
    expect((await answer(page)).html).toContain("This event isn't listed now");
    clock.set(new Date("2026-11-07T15:00:00.000Z"));
    db.query("UPDATE event SET state = 'delisted'").run();
    expect((await answer(page)).html).toContain("This event isn't listed now");
  });

  test("says so when we did not add it, and an unknown code is a 404", async () => {
    const { sent, answer, db, clock } = await site();
    const { id, page } = await sent();
    rejectPostAction(db, id, clock());
    const { html } = await answer(page);
    expect(html).toContain("We didn't add this one");
    expect(html).toContain("What we list");
    expect(html).toContain("mailto:");
    for (const path of [`${PATH}/${crypto.randomUUID()}`, `${PATH}/x`, `${page}/more`]) {
      const missing = await answer(path);
      expect([missing.status, missing.headers.get("x-robots-tag")]).toEqual([404, "noindex"]);
    }
  });
});

test("the sweep deletes what came to nothing after 60 days, and keeps an approved one and one with an event", async () => {
  const { sent, db, clock } = await site();
  const waiting = await sent();
  const rejected = await sent();
  const approved = await sent();
  const withEvent = await sent();
  rejectPostAction(db, rejected.id, clock());
  approvePostAction(db, approved.id, EVENT, clock());
  approvePostAction(db, withEvent.id, { ...EVENT, startsAt: "2026-11-08T19:00", keepWaiting: true }, clock());
  db.query(
    "INSERT INTO post (id, url, host, caption, posted_at, state, created_at) VALUES ('ours', 'https://example.com/', 'x', '', ?1, 'waiting', ?1)",
  ).run(clock().toISOString());
  clock.advance(59 * 24 * 60 * 60 * 1000);
  sweepRows(db, clock(), 7);
  expect(count(db)).toBe(5);
  clock.advance(2 * 24 * 60 * 60 * 1000);
  sweepRows(db, clock(), 7);
  const left = (db.query("SELECT id FROM post").all() as { id: string }[]).map(({ id }) => id);
  expect(left.sort()).toEqual([approved.id, withEvent.id, "ours"].sort());
  expect(left).not.toContain(waiting.id);
  expect(count(db, "post_sent")).toBe(2);
});

test("a sent post is among its host's posts only once it is approved", async () => {
  const { sent, db, clock } = await site();
  const { id } = await sent();
  expect(postsByHost(db, "paper.lantern")).toEqual([]);
  rejectPostAction(db, id, clock());
  expect(postsByHost(db, "paper.lantern")).toEqual([]);
  const other = await sent();
  approvePostAction(db, other.id, EVENT, clock());
  expect(postsByHost(db, "paper.lantern").map((post) => post.id)).toEqual([other.id]);
});

test("no page of it carries PostHog, while the site's other pages do", async () => {
  const { sent, answer, read } = await site();
  const { page } = await sent();
  for (const { html } of [await answer(PATH), await read(), await answer(page), await answer(`${page}x`)])
    expect(html).not.toMatch(/posthog/i);
});

test("the ways in: the footer, a host's page, the sitemap, and robots.txt keeps the private pages out of search", async () => {
  const { sent, db, clock } = await site();
  approvePostAction(db, (await sent()).id, EVENT, clock());
  const options = { analytics: { key: "phc_test", host: "https://us.i.posthog.com" } };
  const get = async (path: string) => plain(await siteResponse(db, new Request(`http://localhost${path}`), clock, options).text());
  for (const path of ["/", "/privacy", "/o/paper-lantern"])
    expect(await get(path)).toContain('<a href="/list-your-event">List your event, free</a>');
  expect(await get("/o/paper-lantern")).toContain("Is this you?");
  expect(await get("/sitemap.xml")).toContain("<loc>http://localhost/list-your-event</loc>");
  expect(await get("/robots.txt")).toContain("Disallow: /list-your-event/\n");
});
