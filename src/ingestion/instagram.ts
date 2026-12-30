/**
 * Reads the hosts' newest Instagram posts into the review queue, through Treg (treg.to), a paid scraping API. Nothing here publishes:
 * a person approves each post (`src/admin/posts.ts`). `fetchPosts` is the only part that knows Treg, so another way to read an account
 * replaces that one function. Why Treg, and its risks: docs/technical/decisions.md, 2026-12-29.
 */
import type { Database } from "bun:sqlite";
import { normalizeHandle } from "@turnout/contract/profile";
import { z } from "zod";
import { normalizeVenue } from "../catalog/dedupe.js";
import type { Clock } from "../utils/clock.js";
import type { FetchLike } from "../utils/http.js";
import { DAY_MS, istCalendarDate } from "../utils/time.js";
import { type CaptionFacts, isOver, readCaption } from "./caption.js";
import { addPost, canonicalPostUrl, hasPost, postsByHandle } from "./posts.js";

const TREG_URL = "https://treg.to/call/crawl4ai.instagram.user.posts";
const TIMEOUT_MS = 20_000;
/** Under a day, so a daily timer that starts a little early still reads, and a second start the same day pays for nothing. */
const READ_AGAIN_HOURS = 20;
/** How long a post with a day in doubt is worth a person's look. */
const DOUBT_DAYS = 14;

// ---- the accounts ----

export interface InstagramAccount {
  name: string;
  /** The last read that worked. */
  lastReadAt: string | null;
  /** Why the newest try did not work, in our own words. */
  lastFailure: string | null;
}

const ACCOUNT = "SELECT name, last_read_at AS lastReadAt, last_failure AS lastFailure FROM instagram_account";

export const instagramAccounts = (db: Database) => db.query(`${ACCOUNT} ORDER BY name`).all() as InstagramAccount[];

/**
 * Adds the names and profile links in a pasted text. What is neither, such as a link to a post, comes back in `bad`. `unread` is every
 * name in it that has never been read, so pasting a list again goes on where a stopped read ended.
 */
export function addAccounts(db: Database, pasted: string, now: Date) {
  const added: string[] = [];
  const known: string[] = [];
  const bad: string[] = [];
  const unread: string[] = [];
  const neverRead = db.query("SELECT 1 FROM instagram_account WHERE name = ? AND last_read_at IS NULL");
  const insert = db.query("INSERT INTO instagram_account (name, added_at) VALUES (?, ?) ON CONFLICT(name) DO NOTHING");
  db.transaction(() => {
    for (const typed of new Set(pasted.split(/[\s,;]+/).filter(Boolean))) {
      // A link to a post can hold a name too, but the post may be a guest's.
      const isPost = canonicalPostUrl(typed.replace(/^(?!https?:)/i, "https://"))?.startsWith("https://www.instagram.com/p/");
      const name = isPost ? null : normalizeHandle("instagram", typed);
      if (name === null) bad.push(typed);
      else if (insert.run(name, now.toISOString()).changes > 0) added.push(name);
      else if (!added.includes(name) && !known.includes(name)) known.push(name);
    }
    unread.push(...[...added, ...known].filter((name) => neverRead.get(name) !== null));
  }).immediate();
  return { added, known, bad, unread };
}

/** How many accounts nothing was read from for two days, though none has a failure of its own: the daily run was stopped, or is off. */
export const countStaleAccounts = (db: Database, now: Date): number =>
  (
    db
      .query("SELECT count(*) AS n FROM instagram_account WHERE last_failure IS NULL AND coalesce(last_read_at, added_at) <= ?")
      .get(new Date(now.getTime() - 2 * DAY_MS).toISOString()) as { n: number }
  ).n;

export const removeAccount = (db: Database, name: string): boolean =>
  db.query("DELETE FROM instagram_account WHERE name = ?").run(name).changes > 0;

// ---- Treg ----

export interface Reader {
  db: Database;
  fetch: FetchLike;
  /** The Treg key. It goes in one header to treg.to and nowhere else. */
  token: string;
  now: Clock;
}

interface InstagramPost {
  url: string;
  owner: string;
  caption: string;
  postedAt: string;
}

/** `stop` means that every other account would fail the same way. The words are ours: what Treg or an error says is never shown or kept. */
interface Failure {
  ok: false;
  failure: string;
  stop: boolean;
}

const failed = (failure: string, stop = false): Failure => ({ ok: false, failure, stop });

const REFUSALS: Record<number, string> = {
  401: "Treg did not accept our key. Check TREG_TOKEN.",
  402: "The Treg account has no money left.",
  403: "Treg did not accept our key. Check TREG_TOKEN.",
  429: "Treg says that we asked too often. Try again later.",
};

const answerSchema = z.object({
  rows: z.array(z.unknown()),
  data: z
    .object({ meta: z.object({ warnings: z.array(z.string()) }) })
    .nullish()
    .catch(null),
});
const rowSchema = z.object({
  url: z.string().transform(canonicalPostUrl).pipe(z.string().startsWith("https://www.instagram.com/p/")),
  taken_at: z.iso.datetime({ offset: true }),
  caption: z.string().max(10_000).nullish(),
  owner: z.string().nullish().catch(null),
});

/** One call, and one more only after a network error or a 5xx. A timeout is not tried again: Treg may have charged for it. */
async function callTreg({ fetch, token }: Reader, name: string): Promise<{ ok: true; body: string } | Failure> {
  for (let tries = 1; ; tries += 1) {
    let failure = "Treg could not be reached.";
    try {
      const response = await fetch(TREG_URL, {
        method: "POST",
        headers: { "content-type": "application/json", "x-treg-token": token },
        body: JSON.stringify({ username: name }),
        // A redirect would carry the key to another site.
        redirect: "manual",
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      if (response.ok) return { ok: true, body: await response.text() };
      const refusal = REFUSALS[response.status];
      if (refusal !== undefined) return failed(refusal, true);
      failure = `Treg could not read it (HTTP ${response.status}).`;
      if (response.status < 500) return failed(failure);
    } catch (error) {
      // The error itself is dropped: its text can hold the header that was refused.
      if (error instanceof Error && error.name === "TimeoutError") return failed("Treg took too long to answer.");
    }
    if (tries === 2) return failed(failure);
  }
}

/** The account's newest posts, at most 12 and in no order, and how many we could not read. */
async function fetchPosts(reader: Reader, name: string): Promise<{ ok: true; posts: InstagramPost[]; unreadable: number } | Failure> {
  const answer = await callTreg(reader, name);
  if (!answer.ok) return answer;
  let json: unknown;
  try {
    json = JSON.parse(answer.body);
  } catch {
    json = null;
  }
  const parsed = answerSchema.safeParse(json);
  const unknownShape = "Treg answered in a form we do not know. If it stays, the reader needs a change.";
  if (!parsed.success) return failed(unknownShape);
  const { rows, data } = parsed.data;
  if (rows.length === 0) {
    return failed(
      data?.meta.warnings.some((warning) => warning.includes("no such account"))
        ? "Instagram has no account of this name. The host may have changed it."
        : "It shows no posts. The account may be private or new.",
    );
  }
  const posts = rows.flatMap((row): InstagramPost[] => {
    const read = rowSchema.safeParse(row);
    if (!read.success) return [];
    const { url, taken_at, caption, owner } = read.data;
    return [
      {
        url,
        // Of a post made with another account, the owner wrote the words and the link leads to them. It is also the same whichever of
        // the two accounts we read first.
        owner: normalizeHandle("instagram", owner ?? "") ?? name,
        caption: caption ?? "",
        postedAt: new Date(taken_at).toISOString(),
      },
    ];
  });
  if (posts.length === 0) return failed(unknownShape);
  return { ok: true, posts, unreadable: rows.length - posts.length };
}

// ---- which posts wait for a person ----

const bare = (caption: string) => caption.replace(/\s+/g, "");
const dayNumber = (instant: string) => Date.parse(istCalendarDate(new Date(instant))) / DAY_MS;

/** The host said the same before, for every day still to come. "This Saturday" a week later is another day. */
function isRepeat(db: Database, post: InstagramPost, days: string[]): boolean {
  const text = bare(post.caption);
  return postsByHandle(db, post.owner).some((held) => {
    if (bare(held.caption) !== text) return false;
    // With no day to compare, the same words within a week are one announcement.
    if (days.length === 0) return Math.abs(dayNumber(post.postedAt) - dayNumber(held.postedAt)) < 7;
    const { dates, doubt } = readCaption(held.caption, held.postedAt);
    // Said again after its first date, a series gives only the days that are left.
    return days.every((day) => day === doubt?.until || dates.some((date) => date.day === day));
  });
}

/**
 * A person already made an event from another post of this host at the same place and start, on every day still to come. A host may post
 * daily about one event for weeks. A new time or place, or words about a change, still wait.
 */
function isListed(db: Database, post: InstagramPost, facts: CaptionFacts, now: Date): boolean {
  const venue = normalizeVenue(facts.venue?.value ?? null);
  if (venue === "" || facts.calledOff || facts.doubt !== null) return false;
  const toCome = facts.dates.filter((date) => !isOver(date, now));
  return postsByHandle(db, post.owner).some((held) => {
    if (held.state !== "approved") return false;
    const made = readCaption(held.caption, held.postedAt);
    return (
      normalizeVenue(made.venue?.value ?? null) === venue &&
      toCome.every(({ day, startsAt }) => made.dates.some((date) => date.day === day && (startsAt === null || startsAt === date.startsAt)))
    );
  });
}

/** Queues a post that announces a day to come, or that may. A post left out is not stored: the next read decides again. */
function takePost(db: Database, post: InstagramPost, now: Date): "queued" | "known" | "repeats" | "skipped" {
  if (hasPost(db, post.url)) return "known";
  const facts = readCaption(post.caption, post.postedAt);
  const { dates, doubt } = facts;
  const days = dates.filter((date) => !isOver(date, now)).map((date) => date.day);
  const isRecent = now.getTime() - Date.parse(post.postedAt) <= DOUBT_DAYS * DAY_MS;
  const until = doubt?.until ?? null;
  const mayCome = doubt !== null && isRecent && (until === null || !isOver({ day: until, startsAt: null }, now));
  if (days.length === 0 && !mayCome) return "skipped";
  if (mayCome && until !== null) days.push(until);
  if (isRepeat(db, post, days) || isListed(db, post, facts, now)) return "repeats";
  addPost(db, { ...post, host: post.owner }, now);
  return "queued";
}

export type ReadResult = { ok: true; queued: number; known: number; repeats: number; skipped: number; unreadable: number } | Failure;

/** Reads one account and queues what is new. Its own failure is kept on its row; one that would stop every account is not. */
export async function readAccount(reader: Reader, name: string): Promise<ReadResult> {
  const { db } = reader;
  const answer = await fetchPosts(reader, name);
  const now = reader.now();
  if (!answer.ok) {
    if (!answer.stop) db.query("UPDATE instagram_account SET last_failure = ? WHERE name = ?").run(answer.failure, name);
    return answer;
  }
  return db
    .transaction((): ReadResult => {
      const row = db
        .query("UPDATE instagram_account SET last_read_at = ?, last_failure = NULL WHERE name = ?")
        .run(now.toISOString(), name);
      if (row.changes === 0) return failed("It was removed while we read it.");
      const count = { ok: true as const, queued: 0, known: 0, repeats: 0, skipped: 0, unreadable: answer.unreadable };
      // The newest first, so of the same words said twice the newest is kept. A pinned post comes early in the answer, however old.
      for (const post of answer.posts.sort((a, b) => b.postedAt.localeCompare(a.postedAt))) count[takePost(db, post, now)] += 1;
      return count;
    })
    .immediate();
}

/** The daily run: every account not read in the last 20 hours, one after another. Not ok when it was stopped or no account works. */
export async function readDueAccounts(reader: Reader, log: (line: string) => void): Promise<{ ok: boolean }> {
  const since = new Date(reader.now().getTime() - READ_AGAIN_HOURS * 60 * 60 * 1000).toISOString();
  const due = reader.db
    .query(`${ACCOUNT} WHERE last_read_at IS NULL OR last_read_at <= ? ORDER BY last_read_at, name`)
    .all(since) as InstagramAccount[];
  let read = 0;
  let queued = 0;
  for (const { name } of due) {
    const result = await readAccount(reader, name);
    if (!result.ok) {
      log(`${name}: ${result.failure}`);
      if (!result.stop) continue;
      log(`Stopped after ${read} of ${due.length} accounts, ${queued} new posts to review.`);
      return { ok: false };
    }
    read += 1;
    queued += result.queued;
    log(
      `${name}: new=${result.queued} known=${result.known} repeats=${result.repeats} no_day_to_come=${result.skipped} unreadable=${result.unreadable}`,
    );
  }
  log(`Read ${read} of ${due.length} accounts, ${queued} new posts to review.`);
  // The others were read in the last 20 hours, so only the accounts that fail each time were left.
  return { ok: read > 0 || due.length < instagramAccounts(reader.db).length || due.length === 0 };
}
