import type { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import type { listPosts } from "../src/admin/posts.js";
import { apiResponse } from "../src/admin/server.js";
import { updateOrganiser } from "../src/catalog/organiser.js";
import { addPost, canonicalPostUrl, sendPost } from "../src/ingestion/posts.js";
import { runSync } from "../src/ingestion/sync.js";
import { item } from "./adminHelpers.js";
import { memoryDb } from "./helpers.js";

const NOW = new Date("2026-12-28T06:00:00.000Z");
const CAPTION = "The Quiet Clay Evening\n📅 Sunday, 3rd January\n⏰ 5 PM – 8 PM\n📍 Moss Room, Banjara Hills\n₹499/-";
const POST = { url: "https://www.instagram.com/p/Abc_1-x/?igsh=q", host: "@Quiet.Clay", caption: CAPTION, postedOn: "2026-12-27" };
const EVENT = {
  title: "The Quiet Clay Evening",
  startsAt: "2027-01-03T17:00",
  endsAt: "2027-01-03T20:00",
  venue: "Moss Room",
  address: "Banjara Hills",
  category: "workshop",
  priceInr: 499,
  host: "Quiet Clay",
  link: "@quiet.clay",
  description: "Make a small bowl.",
};

const send = (db: Database, method: string, path: string, body?: unknown) =>
  apiResponse(
    { read: db, write: db, agentRunsDir: "/nonexistent", now: () => NOW, startRun: () => ({ runId: "r", logPath: "x" }) },
    new Request(`http://127.0.0.1:3001${path}`, {
      method,
      ...(body !== undefined && { headers: { "content-type": "application/json" }, body: JSON.stringify(body) }),
    }),
  );
const status = async (db: Database, path: string, body?: unknown) => (await send(db, "POST", path, body)).status;
const list = async (db: Database) => (await (await send(db, "GET", "/api/posts")).json()) as ReturnType<typeof listPosts>;
const errorOf = async (response: Response) => ((await response.json()) as { error: string }).error;

async function pasted(db: Database, change: Partial<typeof POST> = {}): Promise<string> {
  const response = await send(db, "POST", "/api/posts", { ...POST, ...change });
  expect(response.status).toBe(201);
  return ((await response.json()) as { id: string }).id;
}
const events = (db: Database) => (db.query("SELECT COUNT(*) AS n FROM event").get() as { n: number }).n;
const state = (db: Database) => db.query("SELECT state, decided_at AS at FROM post").get();

test("one post has one address, however it was shared", () => {
  const code = "https://www.instagram.com/p/Abc_1-x/";
  for (const typed of [
    "https://www.instagram.com/p/Abc_1-x/",
    "https://instagram.com/reel/Abc_1-x?igsh=1#top",
    "http://m.instagram.com/some.host/reels/Abc_1-x/",
    " https://www.instagram.com/some.host/p/Abc_1-x/?utm_source=a&img_index=2 ",
    "https://www.instagram.com/tv/Abc_1-x",
  ])
    expect(canonicalPostUrl(typed)).toBe(code);
  expect(canonicalPostUrl("https://www.instagram.com/p/abc_1-X/")).not.toBe(code);
  expect(canonicalPostUrl("https://Example.com/post?id=4&utm_source=x&fbclid=y&gclid=z#more")).toBe("https://example.com/post?id=4");
  for (const typed of ["", "just words", "javascript:alert(1)", "instagram.com/p/abc", "https://"])
    expect(canonicalPostUrl(typed)).toBeNull();
});

describe("the queue", () => {
  test("a pasted post waits with its facts, stores nothing we read, and no event exists yet", async () => {
    const db = memoryDb();
    await pasted(db);
    const { waiting, decided } = await list(db);
    expect(waiting).toMatchObject([
      {
        url: "https://www.instagram.com/p/Abc_1-x/",
        host: "@Quiet.Clay",
        hostName: "@Quiet.Clay",
        link: "https://www.instagram.com/quiet.clay/",
        caption: CAPTION,
        facts: { title: { value: "The Quiet Clay Evening" }, venue: { value: "Moss Room" }, price: { value: 499 } },
        dates: [{ day: "2027-01-03", startsAt: "2027-01-03T11:30:00.000Z", over: false, added: false, repeats: [] }],
        events: [],
      },
    ]);
    expect(decided).toEqual([]);
    expect(events(db)).toBe(0);
    expect(db.query("SELECT * FROM post").get()).toEqual({
      id: expect.any(String),
      url: "https://www.instagram.com/p/Abc_1-x/",
      host: "@Quiet.Clay",
      caption: CAPTION,
      posted_at: "2026-12-26T18:30:00.000Z",
      state: "waiting",
      decided_at: null,
      created_at: NOW.toISOString(),
    });
  });

  test("the same post again is refused, with what became of the first", async () => {
    const db = memoryDb();
    const id = await pasted(db);
    const again = () => send(db, "POST", "/api/posts", { ...POST, url: "https://instagram.com/quiet.clay/reel/Abc_1-x/" });
    let response = await again();
    expect([response.status, await errorOf(response)]).toEqual([409, "this post is here already: it is waiting"]);
    expect(await status(db, `/api/posts/${id}/reject`)).toBe(200);
    response = await again();
    expect([response.status, await errorOf(response)]).toEqual([409, "this post is here already: it is rejected"]);
    // The way in for a reader that is not the form.
    const now = new Date(NOW);
    expect(addPost(db, { ...POST, postedAt: NOW.toISOString() }, now)).toEqual({ ok: false, error: "known", state: "rejected" });
  });

  test("refuses a link that is not one, a day to come, and an unknown field", async () => {
    const db = memoryDb();
    for (const change of [{ url: "some post" }, { postedOn: "2026-12-29" }, { postedOn: "2026-02-30" }, { host: " " }, { extra: 1 }])
      expect(await status(db, "/api/posts", { ...POST, ...change })).toBe(400);
    expect((await list(db)).waiting).toEqual([]);
  });

  test("the soonest date comes first, then posts with no date, then those whose date is over", async () => {
    const db = memoryDb();
    const add = (code: string, caption: string, postedOn = "2026-12-20") =>
      pasted(db, { url: `https://www.instagram.com/p/${code}/`, caption, postedOn });
    await add("over", "📅 21 December, 5 PM");
    await add("none", "What a night");
    await add("late", "📅 9 January, 5 PM");
    await add("soon", "📅 2 January");
    expect((await list(db)).waiting.map((post) => post.url.split("/")[4])).toEqual(["soon", "late", "none", "over"]);
  });

  test("the host is known by its Instagram name, or from the last post approved for it", async () => {
    const db = memoryDb();
    const first = await pasted(db);
    expect(await status(db, `/api/posts/${first}/approve`, { ...EVENT, link: "https://lu.ma/clay" })).toBe(201);
    const second = await pasted(db, { url: "https://www.instagram.com/p/two/" });
    const name = async () => (await list(db)).waiting.find((post) => post.id === second)?.hostName;
    expect(await name()).toBe("Quiet Clay");
    const { id } = db.query("SELECT id FROM organiser").get() as { id: string };
    updateOrganiser(db, id, { name: "Quiet Clay Studio", instagram: "quiet.clay" }, NOW.toISOString());
    expect(await name()).toBe("Quiet Clay Studio");
  });
});

describe("a decision", () => {
  test("approving makes one listed event and closes the post, and a second click makes no other", async () => {
    const db = memoryDb();
    const id = await pasted(db);
    const statuses = await Promise.all([status(db, `/api/posts/${id}/approve`, EVENT), status(db, `/api/posts/${id}/approve`, EVENT)]);
    expect(statuses.sort()).toEqual([201, 409]);
    expect(events(db)).toBe(1);
    expect(db.query("SELECT title, source, starts_at FROM listable_event").get()).toEqual({
      title: EVENT.title,
      source: "manual",
      starts_at: "2027-01-03T11:30:00.000Z",
    });
    expect(state(db)).toEqual({ state: "approved", at: NOW.toISOString() });
    const { waiting, decided } = await list(db);
    expect(waiting).toEqual([]);
    expect(decided).toMatchObject([{ id, state: "approved", events: [{ title: EVENT.title }] }]);
    expect(await status(db, `/api/posts/${id}/reject`)).toBe(409);
    expect(await status(db, `/api/posts/${id}/reopen`)).toBe(409);
  });

  test("an approval that fails leaves the post waiting and writes nothing", async () => {
    const db = memoryDb();
    const id = await pasted(db);
    for (const change of [
      { startsAt: "2026-12-01T17:00" },
      { startsAt: "" },
      { link: "http://x.example.com" },
      { extra: 1 },
      { host: "!!!" },
    ])
      expect(await status(db, `/api/posts/${id}/approve`, { ...EVENT, ...change })).toBe(400);
    expect(state(db)).toEqual({ state: "waiting", at: null });
    expect(events(db)).toBe(0);
    expect(db.query("SELECT COUNT(*) AS n FROM organiser").get()).toEqual({ n: 0 });
    expect(await status(db, "/api/posts/nothing/approve", EVENT)).toBe(404);
  });

  test("a post with two dates waits until the second is added, and the same date twice is refused", async () => {
    const db = memoryDb();
    const id = await pasted(db, { caption: "Clay Evening\n📅 3rd & 10th January\n⏰ 5 PM" });
    const approve = (change: object) => status(db, `/api/posts/${id}/approve`, { ...EVENT, endsAt: null, ...change });
    expect(await approve({ keepWaiting: true })).toBe(201);
    expect(await approve({ keepWaiting: true })).toBe(409);
    expect(events(db)).toBe(1);
    // Rejecting would say that nothing came of it.
    expect(await status(db, `/api/posts/${id}/reject`)).toBe(409);
    const [post] = (await list(db)).waiting;
    // Its own event is no repeat of it.
    expect(post).toMatchObject({ dates: [{ added: true, repeats: [] }, { added: false }], events: [{ title: EVENT.title }] });
    expect(await approve({ startsAt: "2027-01-10T17:00" })).toBe(201);
    expect(state(db)).toMatchObject({ state: "approved" });
    expect(db.query("SELECT COUNT(*) AS n FROM post_event WHERE post_id = ?").get(id)).toEqual({ n: 2 });
  });

  test("a person can say it is done after one date, and not before", async () => {
    const db = memoryDb();
    const id = await pasted(db);
    expect(await status(db, `/api/posts/${id}/done`)).toBe(409);
    expect(await status(db, `/api/posts/${id}/approve`, { ...EVENT, keepWaiting: true })).toBe(201);
    expect(await status(db, `/api/posts/${id}/done`)).toBe(200);
    expect(state(db)).toMatchObject({ state: "approved" });
  });

  test("a rejected post can be put back", async () => {
    const db = memoryDb();
    const id = await pasted(db);
    expect(await status(db, `/api/posts/${id}/reject`)).toBe(200);
    expect((await list(db)).decided).toMatchObject([{ id, state: "rejected", events: [] }]);
    expect(await status(db, `/api/posts/${id}/reject`)).toBe(409);
    expect(await status(db, `/api/posts/${id}/reopen`)).toBe(200);
    expect(state(db)).toEqual({ state: "waiting", at: null });
    expect((await list(db)).waiting).toHaveLength(1);
  });
});

describe("the host's other posts about an event that was added", () => {
  let code = 0;
  const post = (db: Database, caption: string, change: Partial<typeof POST> = {}) =>
    pasted(db, { url: `https://www.instagram.com/p/other${++code}/`, caption, ...change });
  const approve = async (db: Database, id: string, change: object = {}) => {
    const response = await send(db, "POST", `/api/posts/${id}/approve`, { ...EVENT, ...change });
    expect(response.status).toBe(201);
    return ((await response.json()) as { rejected: number }).rejected;
  };
  const waits = async (db: Database) => (await list(db)).waiting.map((held) => held.id).sort();
  const MARKED = "📅 3rd January\n⏰ 5 PM\n📍 Moss Room";

  test("those that say the same are rejected with it, and one can be put back", async () => {
    const db = memoryDb();
    const first = await pasted(db);
    const same = await post(db, `Bring a friend\n${MARKED}`);
    const noTime = await post(db, "Three days to go!\n📅 3rd January | Moss Room", { host: "quiet.clay" });
    expect(await approve(db, first)).toBe(2);
    expect(await waits(db)).toEqual([]);
    expect((await list(db)).decided.map(({ id, state }) => [id, state])).toEqual(
      expect.arrayContaining([
        [first, "approved"],
        [same, "rejected"],
        [noTime, "rejected"],
      ]),
    );
    expect(events(db)).toBe(1);
    expect(await status(db, `/api/posts/${same}/reopen`)).toBe(200);
    expect(await waits(db)).toEqual([same]);
  });

  test("one that somebody sent on the website stays, and shows what came with it", async () => {
    const db = memoryDb();
    const id = await pasted(db);
    const code = crypto.randomUUID();
    const answers = { findUs: "The long table", comesAlone: "We say hello" };
    expect(sendPost(db, { code, url: POST.url, host: POST.host, caption: CAPTION, ...answers }, NOW)).toBe(true);
    expect(await status(db, `/api/posts/${id}/approve`, EVENT)).toBeLessThan(300);
    const { waiting } = await list(db);
    expect(waiting).toMatchObject([{ url: `https://www.instagram.com/p/Abc_1-x/`, sent: answers }]);
    // The code opens the sender's private page, and what the operator copies from the card can end up public.
    expect(JSON.stringify(waiting)).not.toContain(code);
  });

  test("a sent post starts its link from the sender's own, and never from a guessed account", async () => {
    const db = memoryDb();
    const linkFor = async (url: string, host: string, caption = CAPTION) => {
      const code = crypto.randomUUID();
      sendPost(db, { code, url, host, caption, findUs: null, comesAlone: null }, NOW);
      const answer = await list(db);
      expect(JSON.stringify(answer)).not.toContain(code);
      const post = answer.waiting[0]!; // it was just sent
      expect(await status(db, `/api/posts/${post.id}/reject`)).toBeLessThan(300);
      expect(JSON.stringify(await list(db))).not.toContain(code);
      return post.link;
    };
    const page = "https://tickets.example.com/clay";
    expect(await linkFor(page, "Quiet Clay")).toBe(page);
    expect(await linkFor(page, "@quiet.clay", `${CAPTION}\nBook: https://tickets.example.com/words`)).toBe(
      "https://tickets.example.com/words",
    );
    expect(await linkFor("https://www.instagram.com/quiet.clay/", "Clay")).toBe("https://www.instagram.com/quiet.clay/");
    expect(await linkFor(POST.url, "Clay")).toBe("");
    expect(await linkFor("https://www.instagram.com/share/p/Abc/", "Clay")).toBe("");
    expect(await linkFor(POST.url, "@quiet.clay")).toBe("https://www.instagram.com/quiet.clay/");
    expect(await linkFor(POST.url, "instagram.com/quiet.clay")).toBe("https://www.instagram.com/quiet.clay/");
  });

  test("a sent link to an ad is not an ad, so a host turned down in ads cannot hide it", async () => {
    const db = memoryDb();
    db.query(
      "INSERT INTO ad_host (page_id, name, instagram, ad_url, words, found_at, rejected_at) VALUES ('1', 'Quiet Clay', NULL, 'https://example.com/', '', ?1, ?1)",
    ).run(NOW.toISOString());
    const words = "Clay evening\n📅 Tomorrow, 5 PM\n📍 Moss Room\nLink: https://tickets.example.com/clay";
    const ad = "https://www.facebook.com/ads/library/?id=123";
    sendPost(db, { code: crypto.randomUUID(), url: ad, host: "Quiet Clay", caption: words, findUs: null, comesAlone: null }, NOW);
    const { waiting } = await list(db);
    expect(waiting).toMatchObject([{ url: ad, isAd: false, caption: words, dates: [{ day: "2026-12-29" }] }]);
  });

  test("one that says anything else stays", async () => {
    const db = memoryDb();
    const first = await pasted(db);
    const stay = [
      await post(db, "Another place\n📅 3rd January\n⏰ 5 PM\n📍 Fern Hall"),
      await post(db, "No place\n📅 3rd January\n⏰ 5 PM"),
      await post(db, "Another start\n📅 3rd January\n⏰ 11 AM\n📍 Moss Room"),
      await post(db, "Another day too\n📅 3rd & 10th January\n⏰ 5 PM\n📍 Moss Room"),
      await post(db, `Postponed!\n${MARKED}`),
      await post(db, "A day in doubt\n📅 Monday, 3rd January\n📍 Moss Room"),
      await post(db, "No day\n📍 Moss Room"),
      await post(db, "Over\n📅 20th December, 5 PM\n📍 Moss Room", { postedOn: "2026-12-19" }),
      await post(db, `Another host\n${MARKED}`, { host: "fern.house" }),
      await post(db, "Clay Kids Batches\n📅 3rd January\n11 AM and 3 PM\n📍 Moss Room"),
      await post(db, "Two shows\n📅 3rd January\n6 & 8 PM\n📍 Moss Room"),
      await post(db, "No am or pm\n📅 3rd January\n11 to 1\n📍 Moss Room"),
      await post(db, "Batches\n📅 3rd January\nBatch 1: 11 AM - 1 PM\nBatch 2: 3 PM - 5 PM\n📍 Moss Room"),
      await post(db, "Yoga every Sunday from 3rd January\n⏰ 5 PM\n📍 Moss Room"),
    ];
    expect(await approve(db, first)).toBe(0);
    expect(await waits(db)).toEqual(stay.sort());
  });

  test("a post that waits for its second date takes none with it, and nor does a date that was not added", async () => {
    const db = memoryDb();
    const first = await pasted(db, { caption: "Clay\n📅 3rd & 10th January\n⏰ 5 PM\n📍 Moss Room" });
    const third = await post(db, `The 3rd\n${MARKED}`);
    const tenth = await post(db, "The 10th\n📅 10th January\n⏰ 5 PM\n📍 Moss Room");
    expect(await approve(db, first, { keepWaiting: true })).toBe(0);
    expect(await waits(db)).toEqual([first, third, tenth].sort());
    const done = await send(db, "POST", `/api/posts/${first}/done`);
    expect(await done.json()).toEqual({ id: first, rejected: 1 });
    expect(await waits(db)).toEqual([tenth]);
  });

  test("a place corrected in the form takes none with it, and another spelling of it does", async () => {
    const db = memoryDb();
    const first = await pasted(db);
    const second = await post(db, `Again\n${MARKED}`);
    expect(await approve(db, first, { venue: "Fern Hall" })).toBe(0);
    const third = await post(db, `Once more\n${MARKED}`);
    expect(await approve(db, second, { venue: "Moss Room Cafe" })).toBe(1);
    expect(await waits(db)).not.toContain(third);
  });

  test("a start corrected in the form, and a post that has an event of its own, take none away", async () => {
    const db = memoryDb();
    const first = await pasted(db);
    const second = await post(db, `Again\n${MARKED}`);
    expect(await approve(db, first, { startsAt: "2027-01-04T17:00", endsAt: null })).toBe(0);
    expect(await waits(db)).toEqual([second]);
    expect(await approve(db, second, { keepWaiting: true })).toBe(0);
    const third = await post(db, `Once more\n${MARKED}`);
    expect(await approve(db, third)).toBe(0);
    expect(await waits(db)).toEqual([second]);
  });
});

test("events listed on that day with a like title or venue are named, and others are not", async () => {
  const db = memoryDb();
  const five = "2027-01-03T11:30:00.000Z";
  const site = (id: string, title: string, venueName: string, startsAt = five) => item(id, { title, venueName, startsAt });
  await runSync({
    db,
    now: () => NOW,
    fetchedBySource: {
      luma: [
        site("title", "Quiet Clay Evening - Hyderabad", "Another Hall"),
        site("venue", "Pottery for two", "The Moss Room Cafe"),
        site("other", "Stand-up comedy", "Fern Theatre"),
        site("same-place-next-day", "The Quiet Clay Evening", "Moss Room", "2027-01-04T11:30:00.000Z"),
        // 11:45 PM in India on that day, which is still the 3rd.
        site("late", "The Quiet Clay Evening", "Moss Room", "2027-01-03T18:15:00.000Z"),
      ],
    },
  });
  await pasted(db);
  const repeats = (await list(db)).waiting[0]?.dates[0]?.repeats ?? [];
  expect(repeats.map((event) => event.title)).toEqual(["The Quiet Clay Evening", "Quiet Clay Evening - Hyderabad", "Pottery for two"]);
  expect(repeats[2]).toEqual({
    id: expect.any(String),
    title: "Pottery for two",
    startsAt: five,
    timeKind: "timed",
    venueName: "The Moss Room Cafe",
    source: "luma",
  });
  // It never stops the person.
  const { waiting } = await list(db);
  expect(await status(db, `/api/posts/${waiting[0]?.id}/approve`, EVENT)).toBe(201);
});
