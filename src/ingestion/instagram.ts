/**
 * Reads the hosts' newest Instagram posts into the review queue, through Treg (treg.to), a paid scraping API. Nothing here publishes:
 * a person approves each post (`src/admin/posts.ts`). `fetchPosts` is the only part that knows Treg's answer, so another way to read an
 * account replaces that one function. `takePost` holds which posts wait, for these and for the ads (`ads.ts`). Why Treg, and its risks: docs/technical/decisions.md, 2026-12-29.
 */
import type { Database } from "bun:sqlite";
import { normalizeHandle } from "@turnout/contract/profile";
import { z } from "zod";
import { normalizeVenue, VENUE_NAME_THRESHOLD, venueSimilarity } from "../catalog/dedupe.js";
import type { Clock } from "../utils/clock.js";
import { DAY_MS, istCalendarDate } from "../utils/time.js";
import { type CaptionFacts, isOver } from "./caption.js";
import {
  addPost,
  canonicalPostUrl,
  hasPost,
  isAd,
  type Post,
  postEvents,
  postsByHost,
  readPost,
  setPostState,
  waitingPosts,
  wordsOf,
} from "./posts.js";
import { callTreg, type Failure, failed, type Treg, UNKNOWN_FORM } from "./treg.js";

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

/** The account a typed name or profile link means. A link to a post can hold a name too, but the post may be a guest's. */
export const accountName = (typed: string): string | null =>
  canonicalPostUrl(typed.replace(/^(?!https?:)/i, "https://"))?.startsWith("https://www.instagram.com/p/")
    ? null
    : normalizeHandle("instagram", typed);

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
      const name = accountName(typed);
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

export interface Reader extends Treg {
  db: Database;
  now: Clock;
}

/** What a post or an ad says, before a person sees it. */
export type FoundPost = Pick<Post, "url" | "host" | "caption" | "postedAt">;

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

/** The account's newest posts, at most 12 and in no order, and how many we could not read. */
async function fetchPosts(reader: Reader, name: string): Promise<{ ok: true; posts: FoundPost[]; unreadable: number } | Failure> {
  const answer = await callTreg(reader, "crawl4ai.instagram.user.posts", { username: name });
  if (!answer.ok) return answer;
  const parsed = answerSchema.safeParse(answer.json);
  if (!parsed.success) return failed(UNKNOWN_FORM);
  const { rows, data } = parsed.data;
  if (rows.length === 0) {
    return failed(
      data?.meta.warnings.some((warning) => warning.includes("no such account"))
        ? "Instagram has no account of this name. The host may have changed it."
        : "It shows no posts. The account may be private or new.",
    );
  }
  const posts = rows.flatMap((row): FoundPost[] => {
    const read = rowSchema.safeParse(row);
    if (!read.success) return [];
    const { url, taken_at, caption, owner } = read.data;
    return [
      {
        url,
        // Of a post made with another account, the owner wrote the words and the link leads to them. It is also the same whichever of
        // the two accounts we read first.
        host: normalizeHandle("instagram", owner ?? "") ?? name,
        caption: caption ?? "",
        postedAt: new Date(taken_at).toISOString(),
      },
    ];
  });
  if (posts.length === 0) return failed(UNKNOWN_FORM);
  return { ok: true, posts, unreadable: rows.length - posts.length };
}

// ---- which posts wait for a person ----

const bare = (post: Pick<Post, "url" | "caption">) => wordsOf(post).replace(/\s+/g, "");
const dayNumber = (instant: string) => Date.parse(istCalendarDate(new Date(instant))) / DAY_MS;

const venueOf = ({ venue }: CaptionFacts) => normalizeVenue(venue?.value ?? null);

/** It speaks of a change, or gives another place or another start than the one before it. */
const moved = (facts: CaptionFacts, before: CaptionFacts) =>
  facts.calledOff ||
  venueOf(facts) !== venueOf(before) ||
  facts.dates.some(({ day, startsAt }) => before.dates.some((date) => date.day === day && date.startsAt !== startsAt));

/**
 * An advertiser runs the same words under several headlines, and we put the headline after the words.
 * shortcut: a word changed near the start makes another ad, so it waits twice. A studio's two workshops at one time and place can differ
 * by one word too, and losing one is worse than rejecting a second card. Compare the words themselves if such doubles become many.
 */
function startsAlike(a: string, b: string): boolean {
  const shorter = Math.min(a.length, b.length);
  return shorter > 0 && a.slice(0, shorter * 0.75) === b.slice(0, shorter * 0.75);
}

/** The host said the same before, for every day still to come. "This Saturday" a week later is another day. */
function isRepeat(db: Database, post: FoundPost, facts: CaptionFacts, days: string[]): boolean {
  const text = bare(post);
  return postsByHost(db, post.host).some((held) => {
    const said = bare(held);
    if (text !== said && !((isAd(post) || isAd(held)) && startsAlike(text, said) && !moved(facts, readPost(held)))) return false;
    // With no day to compare, the same words within a week are one announcement.
    if (days.length === 0) return Math.abs(dayNumber(post.postedAt) - dayNumber(held.postedAt)) < 7;
    const { dates, doubt } = readPost(held);
    // Said again after its first date, a series gives only the days that are left.
    return days.every((day) => day === doubt?.until || dates.some((date) => date.day === day));
  });
}

type Start = Pick<CaptionFacts["dates"][number], "day" | "startsAt">;

/** It names the same place as an event a person made, no day still to come but the event's own, and no other time. No change, no doubt. */
function saysTheSame(facts: CaptionFacts, venue: string, made: Start[], now: Date): boolean {
  if (venue === "" || venueOf(facts) !== venue || facts.calledOff || facts.moreTimes || facts.doubt !== null) return false;
  const toCome = facts.dates.filter((date) => !isOver(date, now));
  return (
    toCome.length > 0 &&
    toCome.every(({ day, startsAt }) => made.some((date) => date.day === day && (startsAt === null || startsAt === date.startsAt)))
  );
}

/**
 * A person already made an event from another post of this host that says the same. A host may post daily about one event for weeks. A new
 * time or place, or words about a change, still wait.
 */
const isListed = (db: Database, post: FoundPost, facts: CaptionFacts, now: Date): boolean =>
  postsByHost(db, post.host).some((held) => {
    if (held.state !== "approved") return false;
    const made = readPost(held);
    return saysTheSame(facts, venueOf(made), made.dates, now);
  });

/**
 * Once a person is done with a post, rejects the waiting posts of its host that `isListed` would leave out today, and says how many. The
 * days, the starts and the place are those of the events the person made, so what was left out or corrected in the form takes no other
 * post with it. Each one can be
 * put back.
 */
export function rejectListed(db: Database, done: Post, now: Date): number {
  const facts = readPost(done);
  const venue = venueOf(facts);
  const made = postEvents(db, done.id)
    .filter(({ venueName }) => venueSimilarity(venueName, facts.venue?.value ?? null) >= VENUE_NAME_THRESHOLD)
    .map(({ startsAt }) => ({ day: istCalendarDate(new Date(startsAt)), startsAt }));
  const ofHost = new Set(postsByHost(db, normalizeHandle("instagram", done.host) ?? done.host).map(({ id }) => id));
  const same = waitingPosts(db).filter(
    (post) => ofHost.has(post.id) && postEvents(db, post.id).length === 0 && saysTheSame(readPost(post), venue, made, now),
  );
  for (const { id } of same) setPostState(db, id, "rejected", now);
  return same.length;
}

/** Queues a post or an ad that announces a day to come, or that may. A post left out is not stored: the next read decides again. */
export function takePost(db: Database, post: FoundPost, now: Date): "queued" | "known" | "repeats" | "skipped" {
  if (hasPost(db, post.url)) return "known";
  const facts = readPost(post);
  const { dates, doubt } = facts;
  const days = dates.filter((date) => !isOver(date, now)).map((date) => date.day);
  const isRecent = now.getTime() - Date.parse(post.postedAt) <= DOUBT_DAYS * DAY_MS;
  const until = doubt?.until ?? null;
  const mayCome = doubt !== null && isRecent && (until === null || !isOver({ day: until, startsAt: null }, now));
  if (days.length === 0 && !mayCome) return "skipped";
  if (mayCome && until !== null) days.push(until);
  if (isRepeat(db, post, facts, days) || isListed(db, post, facts, now)) return "repeats";
  addPost(db, post, now);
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
