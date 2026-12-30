import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { apiResponse } from "../src/admin/server.js";
import { addAccounts, instagramAccounts, type Reader, readAccount, readDueAccounts, removeAccount } from "../src/ingestion/instagram.js";
import { addPost, sendPost } from "../src/ingestion/posts.js";
import { fixedClock } from "../src/utils/clock.js";
import { memoryDb } from "./helpers.js";

// A Tuesday, 11:30 in India.
const NOW = "2026-12-29T06:00:00.000Z";
const KEY = "not-a-real-key";
const UNKNOWN = {
  rows: [],
  data: { meta: { warnings: ["module: instagram-posts: @x: no such account: Instagram has no user of that name"] } },
};

let serial = 0;
const row = (caption: string | null | undefined, takenAt = "2026-12-28T10:00:00Z", more: object = {}) => {
  serial += 1;
  return {
    url: `https://www.instagram.com/p/Code${serial}/`,
    code: `Code${serial}`,
    owner: "quiet.clay",
    taken_at: takenAt,
    caption,
    kind: "reel",
    likes: 4,
    ...more,
  };
};
const answer = (...rows: unknown[]) => ({ rows, partial: true, data: { meta: { partial: true, warnings: ["12 posts"] } } });

type Reply = { status?: number; body: unknown } | Error;
/** Treg with an answer for each account: one for every call, or a list used in order. */
function treg(replies: Record<string, Reply | Reply[]>, start = NOW) {
  const db = memoryDb();
  const calls: { name: string; url: string; init: RequestInit }[] = [];
  const now = fixedClock(start);
  const reader: Reader = {
    db,
    token: KEY,
    now,
    fetch: async (url, init) => {
      const name = (JSON.parse(String(init.body)) as { username: string }).username;
      calls.push({ name, url, init });
      const held = replies[name];
      const reply = Array.isArray(held) ? held.shift() : held;
      if (reply === undefined) throw new Error(`no answer for ${name}`);
      if (reply instanceof Error) throw reply;
      return new Response(typeof reply.body === "string" ? reply.body : JSON.stringify(reply.body), { status: reply.status ?? 200 });
    },
  };
  addAccounts(db, Object.keys(replies).join(" "), now());
  return { db, reader, now, calls, replies };
}
const one = (...rows: unknown[]) => treg({ "quiet.clay": { body: answer(...rows) } });
const captions = (db: Database) => (db.query("SELECT caption FROM post ORDER BY posted_at").values() as string[][]).flat();
const account = (db: Database, name = "quiet.clay") => instagramAccounts(db).find((held) => held.name === name);

test("one call: the name in the body, the key in a header, no redirect followed, and a time limit", async () => {
  const { reader, calls } = one(row("Clay evening\n📅 3rd January, 5 PM"));
  await readAccount(reader, "quiet.clay");
  expect(calls).toHaveLength(1);
  const [{ url, init }] = calls as [(typeof calls)[number]];
  expect(url).toBe("https://treg.to/call/crawl4ai.instagram.user.posts");
  expect(init).toMatchObject({ method: "POST", redirect: "manual", body: '{"username":"quiet.clay"}' });
  expect(new Headers(init.headers).get("x-treg-token")).toBe(KEY);
  expect(init.signal).toBeInstanceOf(AbortSignal);
});

describe("which posts wait for a person", () => {
  test.each([
    ["a day to come", "Clay evening\n📅 Sunday, 3rd January\n⏰ 5 PM", "2026-12-28T10:00:00Z", 1],
    ["today, with no time", "Clay evening\n📅 29th December", "2026-12-28T10:00:00Z", 1],
    ["today, and the time has gone", "Clay evening\n📅 29th December, 10 AM", "2026-12-28T10:00:00Z", 0],
    ["one day over and one to come", "Clay evening\n📅 27th December and 3rd January", "2026-12-20T10:00:00Z", 1],
    ["days that are over", "Clay evening\n📅 27th December, 5 PM", "2026-12-20T10:00:00Z", 0],
    ["no day at all", "Our studio is made of wood and light.", "2026-12-28T10:00:00Z", 0],
    ["the wrong weekday", "Clay evening\n📅 Friday, 3rd January", "2026-12-28T10:00:00Z", 1],
    ["a month alone", "Clay camp\n📅 January", "2026-12-28T10:00:00Z", 1],
    ["a month alone, 15 days ago", "Clay camp\n📅 January", "2026-12-14T05:00:00Z", 0],
    ["this Sunday, said on a Sunday", "Join us this Sunday at 5 PM", "2026-12-27T10:00:00Z", 1],
    ["several days that have begun", "Clay fair\n📅 28 December to 2 January", "2026-12-20T10:00:00Z", 1],
    ["an evening that has been", "Thank you for the clay evening on 26 December!", "2026-12-28T10:00:00Z", 0],
    // Words about booking, an offer or the last evening beside the day.
    ["a day and a call to register", "Join us on 5 January at 7 PM. Registration link in bio", "2026-12-28T10:00:00Z", 1],
    ["register now for the day", "Clay evening\nRegister now for 3 January, 5 PM", "2026-12-28T10:00:00Z", 1],
    ["register at the link", "Clay evening\nSunday, 3 January, 5 PM. Limited seats, register at the link", "2026-12-28T10:00:00Z", 1],
    ["a day and an offer", "Clay evening on 3 January, 5 PM. Offer: 10% off", "2026-12-28T10:00:00Z", 1],
    ["the last evening and the next", "We had fun on 27 December. Next one on 3 January, 5 PM", "2026-12-28T10:00:00Z", 1],
    ["registrations are open", "Registrations open! 10 January, 5 PM, Studio", "2026-12-28T10:00:00Z", 1],
    ["this Saturday, register now", "Clay evening this Saturday, 7 PM. Register now", "2026-12-28T10:00:00Z", 1],
    ["this Saturday, book now", "Clay evening this Saturday, 7 PM. Book now", "2026-12-28T10:00:00Z", 1],
    ["register now, and the day is over", "Register now for 27 December, 5 PM", "2026-12-20T10:00:00Z", 0],
    ["the day is over, and so is the last day to book", "📅 27 December, 5 PM\nBook before 26 December", "2026-12-20T10:00:00Z", 0],
    // A day in doubt that is over, whatever it meant.
    ["two days that are over", "Clay fair\n📅 19-20 December, 11 AM", "2026-12-16T10:00:00Z", 0],
    ["two days that were over when it was posted", "Clay fair\n📅 19-20 December", "2026-12-22T10:00:00Z", 0],
    ["thanks for two days", "What a lovely time at our 19 to 20 December workshop", "2026-12-22T10:00:00Z", 0],
    ["this Sunday, said on a Sunday nine days ago", "Join us this Sunday at 5 PM", "2026-12-20T10:00:00Z", 0],
    ["a marked day that had passed", "Clay evening\n📅 27 December, 5 PM", "2026-12-28T10:00:00Z", 0],
    // A day that only a person can place.
    ["this coming Sunday", "Clay jam this coming Sunday, 5 PM", "2026-12-28T10:00:00Z", 1],
    ["next Sunday", "See you next Sunday at 5 PM", "2026-12-28T10:00:00Z", 1],
    ["on Sunday", "Clay jam on Sunday, 5 PM at the studio", "2026-12-28T10:00:00Z", 1],
    ["on Sunday, and it is over", "Clay jam on Sunday, 5 PM at the studio", "2026-12-24T10:00:00Z", 0],
    ["this weekend", "Join us this weekend at our studio, 5 PM", "2026-12-28T10:00:00Z", 1],
    ["New Year's Eve", "New Year’s Eve party at the studio, 8 PM onwards", "2026-12-28T10:00:00Z", 1],
    ["31st night", "31st night party! 8 PM onwards", "2026-12-28T10:00:00Z", 1],
    ["a day in numbers", "Clay on 03/01 at 5 PM", "2026-12-28T10:00:00Z", 1],
    ["a weekend with no time", "Another weekend, another batch", "2026-12-28T10:00:00Z", 0],
    ["opening hours", "Our studio: Monday to Friday, 11 AM - 8 PM", "2026-12-28T10:00:00Z", 0],
    ["open 24/7", "Open 24/7, chai from 5 PM", "2026-12-28T10:00:00Z", 0],
    ["every Sunday", "Clay jam every Sunday, 5 PM", "2026-12-28T10:00:00Z", 0],
    ["thanks for Sunday", "Last Sunday at 5 PM we made forty bowls", "2026-12-28T10:00:00Z", 0],
    ["the sale opens on a weekday", "Tickets drop on Sunday, 10 AM", "2026-12-28T10:00:00Z", 0],
  ])("%s", async (_, caption, takenAt, queued) => {
    const { reader, db } = one(row(caption, takenAt));
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ ok: true, queued, skipped: 1 - queued });
    expect(captions(db)).toEqual(queued ? [caption] : []);
  });

  test("a queued post keeps the caption, the owner and the moment, and waits", async () => {
    const post = row("Clay evening\n📅 3rd January", "2026-12-28T10:00:00+05:30");
    const { reader, db } = one(post);
    await readAccount(reader, "quiet.clay");
    expect(db.query("SELECT url, host, caption, posted_at, state FROM post").get()).toEqual({
      url: post.url,
      host: "quiet.clay",
      caption: post.caption,
      posted_at: "2026-12-28T04:30:00.000Z",
      state: "waiting",
    });
    expect(account(db)).toEqual({ name: "quiet.clay", lastReadAt: NOW, lastFailure: null });
  });

  test("a post we have is left as it is, also when a person rejected it", async () => {
    const post = row("Clay evening\n📅 3rd January");
    const { reader, db } = one(post);
    await readAccount(reader, "quiet.clay");
    db.exec(`UPDATE post SET state = 'rejected', decided_at = '${NOW}'`);
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 0, known: 1 });
    expect(db.query("SELECT state FROM post").all()).toEqual([{ state: "rejected" }]);
  });

  test("a pinned post from years ago stands second in the answer and is not taken for a new one", async () => {
    const { reader, db } = one(
      row("Clay evening\n📅 3rd January"),
      row("Our first evening\n📅 9th January", "2024-01-05T10:00:00Z"),
      row("Glaze morning\n📅 4th January", "2026-12-27T10:00:00Z"),
    );
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 2, skipped: 1 });
    expect(captions(db)).toEqual(["Glaze morning\n📅 4th January", "Clay evening\n📅 3rd January"]);
  });

  test("a post without a caption and a broken row do not spoil the others", async () => {
    const { reader, db } = one(
      row(null),
      row(undefined),
      row("Clay evening\n📅 3rd January", "last week"),
      row("Clay evening\n📅 3rd January", undefined, { url: "https://example.com/p/abc/" }),
      row("Clay evening\n📅 3rd January", undefined, { url: "javascript:alert(1)" }),
      "not a post",
      row("Glaze morning\n📅 4th January", undefined, { owner: 7 }),
    );
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ ok: true, queued: 1, skipped: 2, unreadable: 4 });
    expect(captions(db)).toEqual(["Glaze morning\n📅 4th January"]);
  });

  test("a post made with another account is kept under its owner", async () => {
    const { reader, db } = one(row("Clay evening\n📅 3rd January", undefined, { owner: "Fern.Hall" }));
    await readAccount(reader, "quiet.clay");
    expect(db.query("SELECT host FROM post").get()).toEqual({ host: "fern.hall" });
  });
});

describe("the same words again", () => {
  const WORDS = "Clay evening\nJoin us this Saturday at 5 PM";

  test("in one answer the newest is kept, whatever the order and the spaces", async () => {
    const newest = row("Clay  evening\n\nJoin us this Saturday at 5 PM ", "2026-12-29T04:00:00Z");
    const { reader, db } = one(row(WORDS, "2026-12-27T10:00:00Z"), newest, row(WORDS, "2026-12-28T10:00:00Z"));
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 1, repeats: 2 });
    expect(db.query("SELECT url FROM post").all()).toEqual([{ url: newest.url }]);
  });

  test("a later read leaves them out in any state, and a week later they are another day", async () => {
    const { reader, db, now, replies } = one(row(WORDS, "2026-12-28T10:00:00Z"));
    await readAccount(reader, "quiet.clay");
    db.exec(`UPDATE post SET state = 'rejected', decided_at = '${NOW}'`);
    now.set("2026-12-30T06:00:00Z");
    replies["quiet.clay"] = { body: answer(row(WORDS, "2026-12-30T05:00:00Z")) };
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 0, repeats: 1 });
    now.set("2027-01-05T06:00:00Z");
    replies["quiet.clay"] = { body: answer(row(WORDS, "2027-01-04T10:00:00Z")) };
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 1, repeats: 0 });
  });

  test.each([
    ["a series after its first date", "Board games night\n📅 3rd & 10th January\n7 PM", "2026-12-28T10:00:00Z", "2027-01-05T10:00:00Z"],
    ["several days that have begun", "Clay fair\n📅 28 December to 2 January", "2026-12-28T04:00:00Z", "2026-12-29T10:00:00Z"],
  ])("%s says nothing new, in a later read and inside one answer", async (_, words, first, again) => {
    const { reader, db, now, replies } = one(row(words, first));
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 1 });
    now.set(again);
    replies["quiet.clay"] = { body: answer(row(words, again)) };
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 0, repeats: 1 });
    db.exec("DELETE FROM post");
    replies["quiet.clay"] = { body: answer(row(words, first), row(words, again)) };
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 1, repeats: 1 });
  });

  test("a post pasted by hand counts, however its host was typed, and another host's does not", async () => {
    const { reader, db, now } = one(row("Clay evening\n📅 3rd January"));
    const paste = (url: string, host: string) =>
      addPost(db, { url, host, caption: "Clay evening\n📅 3rd January", postedAt: "2026-12-26T18:30:00.000Z" }, now());
    paste("https://www.instagram.com/p/other/", "not.quiet.clay");
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 1 });
    db.exec("DELETE FROM post");
    paste("https://www.instagram.com/p/hand/", "@Quiet.Clay");
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 0, repeats: 1 });
  });

  describe("another post about an event a person has made", () => {
    const FAIR = "Clay fair\n📅 7th February 2027\n📍 Moss Room, Hyderabad\n⏰ 11 AM to 10 PM";
    test.each([
      ["other words", "Meet the makers\n📅 7th February 2027\n📍 Moss Room, Hyderabad\n⏰ 11 AM to 10 PM", 0],
      ["no time given", "Meet the makers\n📅 7th February 2027\n📍 Moss Room", 0],
      ["another time", "Meet the makers\n📅 7th February 2027\n📍 Moss Room\n⏰ 4 PM to 10 PM", 1],
      ["another place", "Meet the makers\n📅 7th February 2027\n📍 Fern Hall\n⏰ 11 AM to 10 PM", 1],
      ["no place", "Meet the makers\n📅 7th February 2027\n⏰ 11 AM to 10 PM", 1],
      ["one more day", "Meet the makers\n📅 7th & 8th February 2027\n📍 Moss Room\n⏰ 11 AM to 10 PM", 1],
      ["it is called off", "The clay fair is cancelled\n📅 7th February 2027\n📍 Moss Room\n⏰ 11 AM to 10 PM", 1],
    ])("%s", async (_, words, queued) => {
      const { reader, db, replies } = one(row(FAIR));
      await readAccount(reader, "quiet.clay");
      db.exec(`UPDATE post SET state = 'approved', decided_at = '${NOW}'`);
      replies["quiet.clay"] = { body: answer(row(words)) };
      expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued, repeats: 1 - queued });
    });

    test("until a person has made it, each of them waits", async () => {
      const { reader } = one(row(FAIR), row("Meet the makers\n📅 7th February 2027\n📍 Moss Room\n⏰ 11 AM to 10 PM"));
      expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 2 });
    });
  });

  test("a copy that somebody sent on the website keeps the real post out only once it is approved", async () => {
    const caption = "Clay evening\n📅 3rd January, 5 PM\n📍 Moss Room";
    const { db, reader, now, replies } = one(row(caption));
    const url = `https://www.instagram.com/p/Code${serial}/`;
    const copy = { code: crypto.randomUUID(), url, host: "quiet.clay", caption, findUs: null, comesAlone: null };
    expect(sendPost(db, copy, now())).toBe(true);
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 1, known: 0, repeats: 0 });
    expect(captions(db)).toHaveLength(2);

    db.query("DELETE FROM post WHERE url = ?").run(url);
    db.query("UPDATE post SET state = 'rejected', decided_at = created_at").run();
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 1 });

    db.query("DELETE FROM post WHERE url = ?").run(url);
    db.query("UPDATE post SET state = 'approved'").run();
    replies["quiet.clay"] = { body: answer(row(caption)) };
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 0, repeats: 1 });
  });

  test("with no day to compare, the same words are one announcement for a week", async () => {
    const words = "Clay camp\n📅 January";
    const { reader } = one(row(words, "2026-12-27T10:00:00Z"), row(words, "2026-12-27T05:00:00Z"), row(words, "2026-12-20T10:00:00Z"));
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 2, repeats: 1 });
  });
});

describe("failures", () => {
  const good = { body: answer(row("Clay evening\n📅 3rd January")) };
  const timeout = new DOMException("The operation timed out.", "TimeoutError");

  test.each<[string, Reply[], string, number]>([
    ["an unknown account", [{ body: UNKNOWN }], "Instagram has no account of this name", 1],
    ["an account that shows nothing", [{ body: { rows: [] } }], "It shows no posts", 1],
    ["another shape", [{ body: { posts: [] } }], "a form we do not know", 1],
    ["rows of another shape", [{ body: { rows: [{ link: "x" }] } }], "a form we do not know", 1],
    ["no JSON", [{ body: "<html>upstream-words</html>" }], "a form we do not know", 1],
    ["a bad request", [{ status: 400, body: "upstream-words" }], "HTTP 400", 1],
    ["a redirect", [{ status: 302, body: "" }], "HTTP 302", 1],
    [
      "two server errors",
      [
        { status: 502, body: "upstream-words" },
        { status: 503, body: "" },
      ],
      "HTTP 503",
      2,
    ],
    ["no network, twice", [new Error(`bad header ${KEY}`), new Error(`bad header ${KEY}`)], "could not be reached", 2],
    ["a timeout", [timeout], "took too long", 1],
  ])("%s is said in our own words on its row, and the next account is read", async (_, replies, words, tries) => {
    const { reader, db, calls } = treg({ "a.gone": replies, "quiet.clay": good });
    const log: string[] = [];
    expect(await readDueAccounts(reader, (line) => log.push(line))).toEqual({ ok: true });
    expect(calls.filter((call) => call.name === "a.gone")).toHaveLength(tries);
    expect(account(db, "a.gone")).toMatchObject({ lastReadAt: null, lastFailure: expect.stringContaining(words) });
    expect(log).toEqual([
      `a.gone: ${account(db, "a.gone")?.lastFailure}`,
      "quiet.clay: new=1 known=0 repeats=0 no_day_to_come=0 unreadable=0",
      "Read 1 of 2 accounts, 1 new posts to review.",
    ]);
    const kept = JSON.stringify([log, db.query("SELECT * FROM instagram_account").all(), db.query("SELECT * FROM post").all()]);
    expect(kept).not.toContain(KEY);
    expect(kept).not.toContain("upstream-words");
  });

  test("a second try can work, and a read that works clears the failure and not the other way round", async () => {
    const { reader, db, replies } = treg({ "quiet.clay": [{ status: 500, body: "" }, good] });
    expect(await readAccount(reader, "quiet.clay")).toMatchObject({ queued: 1 });
    replies["quiet.clay"] = { body: UNKNOWN };
    await readAccount(reader, "quiet.clay");
    expect(account(db)).toMatchObject({ lastReadAt: NOW, lastFailure: expect.stringContaining("no account") });
    replies["quiet.clay"] = good;
    await readAccount(reader, "quiet.clay");
    expect(account(db)).toMatchObject({ lastFailure: null });
  });

  test.each([401, 402, 403, 429])("HTTP %d stops the run at once and blames no account", async (status) => {
    const { reader, db, calls } = treg({ "a.first": good, "b.second": { status, body: "upstream-words" }, "quiet.clay": good });
    const log: string[] = [];
    expect(await readDueAccounts(reader, (line) => log.push(line))).toEqual({ ok: false });
    expect(calls.map((call) => call.name)).toEqual(["a.first", "b.second"]);
    expect(account(db, "b.second")).toMatchObject({ lastReadAt: null, lastFailure: null });
    expect(log.at(-1)).toBe("Stopped after 1 of 3 accounts, 1 new posts to review.");
    expect(log.join()).not.toContain("upstream-words");
  });

  test("a run in which every account failed is not well, and one with nothing to read is", async () => {
    const { reader, db } = treg({ "a.gone": { body: UNKNOWN } });
    expect(await readDueAccounts(reader, () => {})).toEqual({ ok: false });
    addAccounts(db, "quiet.clay", reader.now());
    db.exec(`UPDATE instagram_account SET last_read_at = '${NOW}' WHERE name = 'quiet.clay'`);
    expect(await readDueAccounts(reader, () => {})).toEqual({ ok: true });
    removeAccount(db, "a.gone");
    expect(await readDueAccounts(reader, () => {})).toEqual({ ok: true });
  });

  test("an account removed while it was read queues nothing", async () => {
    const { reader, db } = treg({ "quiet.clay": good });
    const reading = readAccount(reader, "quiet.clay");
    removeAccount(db, "quiet.clay");
    expect(await reading).toMatchObject({ ok: false });
    expect(captions(db)).toEqual([]);
  });
});

test("an account is read again only after 20 hours", async () => {
  const { reader, now, calls } = one(row("Clay evening\n📅 3rd January"));
  const run = () => readDueAccounts(reader, () => {});
  await run();
  now.advance(20 * 3_600_000 - 1);
  expect(await run()).toEqual({ ok: true });
  expect(calls).toHaveLength(1);
  now.advance(1);
  await run();
  expect(calls).toHaveLength(2);
});

test("read-posts without a key says so in one line, ends well and makes no file", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "read-posts-"));
  const dbPath = path.join(dir, "db.sqlite");
  const { exitCode, stdout, stderr } = Bun.spawnSync(["bun", "run", "src/cli.ts", "read-posts", "--db", dbPath], {
    env: { ...process.env, TREG_TOKEN: "" },
  });
  expect({ exitCode, stdout: stdout.toString(), stderr: stderr.toString() }).toEqual({
    exitCode: 0,
    stdout: "TREG_TOKEN is not set, so no Instagram account was read and no ad was searched.\n",
    stderr: "",
  });
  expect(fs.readdirSync(dir)).toEqual([]);
  fs.rmSync(dir, { recursive: true });
});

describe("the admin's list of accounts", () => {
  const api = ({ db, fetch, now }: Reader, tregToken: string | null = KEY) => {
    const call = async (method: string, route = "", body?: unknown) => {
      const response = await apiResponse(
        { read: db, write: db, agentRunsDir: "/nonexistent", now, fetch, tregToken, startRun: () => ({ runId: "r", logPath: "x" }) },
        new Request(`http://127.0.0.1:3001/api/instagram-accounts${route}`, {
          method,
          ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
        }),
      );
      return { status: response.status, body: response.status === 204 ? null : ((await response.json()) as unknown) };
    };
    return call;
  };

  test("names and profile links are added, what is neither is named back, and nothing is added twice", async () => {
    const { reader } = treg({ "quiet.clay": { body: UNKNOWN } });
    const call = api(reader, null);
    const names =
      "@Fern.Hall, https://www.instagram.com/moss_room/?hl=en\nfern.hall;quiet.clay\nhttps://www.instagram.com/p/Abc1/ instagram.com/some.host/reel/Abc2/ https://www.instagram.com/share/Abc3 https://example.com/x no!";
    expect(await call("POST", "", { names })).toEqual({
      status: 201,
      body: {
        added: ["fern.hall", "moss_room"],
        known: ["quiet.clay"],
        bad: [
          "https://www.instagram.com/p/Abc1/",
          "instagram.com/some.host/reel/Abc2/",
          "https://www.instagram.com/share/Abc3",
          "https://example.com/x",
          "no!",
        ],
        unread: ["fern.hall", "moss_room", "quiet.clay"],
      },
    });
    expect((await call("GET")).body).toEqual({
      accounts: ["fern.hall", "moss_room", "quiet.clay"].map((name) => ({ name, lastReadAt: null, lastFailure: null })),
      stale: 0,
    });
    expect((await call("POST", "", { names: " " })).status).toBe(400);
    expect((await call("POST", "", { names: "a", more: 1 })).status).toBe(400);
  });

  test("a list pasted again gives the names that were never read, once each", async () => {
    const { reader } = treg({
      "quiet.clay": { body: answer(row("Clay evening\n📅 3rd January")) },
      "moss.room": { status: 429, body: "" },
    });
    const call = api(reader);
    await call("POST", "/quiet.clay/read");
    expect((await call("POST", "/moss.room/read")).status).toBe(503);
    expect((await call("POST", "", { names: "quiet.clay moss.room @moss.room" })).body).toEqual({
      added: [],
      known: ["quiet.clay", "moss.room"],
      bad: [],
      unread: ["moss.room"],
    });
  });

  test("accounts that a stopped run left unread for two days are counted, and one with its own failure is not", async () => {
    const good = { body: answer(row("Clay evening\n📅 3rd January")) };
    const { reader, now, replies } = treg({ "a.first": good, "b.never": { status: 402, body: "" }, "c.gone": { body: UNKNOWN } });
    const call = api(reader);
    const stale = async () => ((await call("GET")).body as { stale: number }).stale;
    await readAccount(reader, "c.gone");
    await readDueAccounts(reader, () => {});
    replies["a.first"] = { status: 402, body: "" };
    now.advance(2 * 86_400_000 - 1);
    await readDueAccounts(reader, () => {});
    expect(await stale()).toBe(0);
    now.advance(1);
    expect(await stale()).toBe(2);
    replies["a.first"] = good;
    await readAccount(reader, "a.first");
    expect(await stale()).toBe(1);
  });

  test("a read answers with what it found, and with the account's own failure", async () => {
    const { reader } = treg({ "quiet.clay": { body: answer(row("Clay evening\n📅 3rd January")) }, "a.gone": { body: UNKNOWN } });
    const call = api(reader);
    expect(await call("POST", "/quiet.clay/read")).toEqual({
      status: 200,
      body: { ok: true, queued: 1, known: 0, repeats: 0, skipped: 0, unreadable: 0 },
    });
    expect(await call("POST", "/a.gone/read")).toMatchObject({ status: 200, body: { ok: false } });
    expect(await call("POST", "/nobody/read")).toMatchObject({ status: 404 });
  });

  test("a second click while it reads does not pay twice", async () => {
    const { reader, calls } = one(row("Clay evening\n📅 3rd January"));
    const call = api(reader);
    const [first, second] = await Promise.all([call("POST", "/quiet.clay/read"), call("POST", "/quiet.clay/read")]);
    expect([first.status, second.status]).toEqual([200, 409]);
    expect(calls).toHaveLength(1);
    expect((await call("POST", "/quiet.clay/read")).status).toBe(200);
  });

  test("without a key, and when Treg refuses it, a read is a 503 in plain words", async () => {
    const { reader, calls } = treg({ "quiet.clay": { status: 402, body: "upstream-words" } });
    expect(await api(reader, null)("POST", "/quiet.clay/read")).toEqual({
      status: 503,
      body: { error: "Reading is off: TREG_TOKEN is not set on the admin process" },
    });
    expect(calls).toHaveLength(0);
    expect(await api(reader)("POST", "/quiet.clay/read")).toEqual({ status: 503, body: { error: "The Treg account has no money left." } });
  });

  test("removing an account leaves its posts", async () => {
    const { reader, db } = one(row("Clay evening\n📅 3rd January"));
    const call = api(reader);
    await call("POST", "/quiet.clay/read");
    expect((await call("DELETE", "/quiet.clay")).status).toBe(204);
    expect((await call("DELETE", "/quiet.clay")).status).toBe(404);
    expect(instagramAccounts(db)).toEqual([]);
    expect(captions(db)).toHaveLength(1);
  });
});
