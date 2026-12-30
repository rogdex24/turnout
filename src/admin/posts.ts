/** The To review page: a host's post is pasted, its facts are read, and a person approves, edits or rejects them. Nothing is public before that. */
import type { Database } from "bun:sqlite";
import { hostApp } from "@turnout/contract/hostLink";
import { normalizeHandle } from "@turnout/contract/profile";
import { z } from "zod";
import { classify } from "../catalog/category.js";
import { normalizeTitle, TITLE_THRESHOLD, titleSimilarity, venueSimilarity } from "../catalog/dedupe.js";
import { adHosts, failedSearches, followAdHost, setAdHostRejected } from "../ingestion/ads.js";
import { isOver } from "../ingestion/caption.js";
import {
  addAccounts,
  countStaleAccounts,
  instagramAccounts,
  type Reader,
  readAccount,
  rejectListed,
  removeAccount,
} from "../ingestion/instagram.js";
import {
  addPost,
  adLink,
  decidedPosts,
  isAd,
  isSent,
  linkOf,
  linkPostEvent,
  type Post,
  type PostState,
  postById,
  postEvents,
  readPost,
  sentWith,
  setPostState,
  waitingPosts,
} from "../ingestion/posts.js";
import { addDaysToDate, istCalendarDate, startOfDayIst } from "../utils/time.js";
import { bad, createManualEventAction, HttpError, parseBody } from "./api.js";

const DECIDED_SHOWN = 50;
const REPEATS_SHOWN = 5;
/** Looser than dedupe's, so "Moss Room" finds "The Moss Room Cafe": a person looks at each one, and a missed repeat is two pages for one event. */
const LIKE_VENUE = 0.75;

interface ListedEvent {
  id: string;
  title: string;
  startsAt: string;
  timeKind: "timed" | "date-only";
  venueName: string | null;
  source: string;
}

/** How alike two titles are. A site often adds the place or a slogan to a name, so a name of two words or more inside the other is alike. */
function titleLikeness(a: string, b: string): number {
  const [x, y] = [a, b].map((title) => normalizeTitle(title).replace(/^the /, "")) as [string, string];
  const [short, long] = x.length < y.length ? [x, y] : [y, x];
  return short.includes(" ") && ` ${long} `.includes(` ${short} `) ? 1 : titleSimilarity(x, y);
}

/** The events already listed on that India day with a like title or venue, the nearest first. Events added by hand never merge with a site's. */
function repeatsOn(db: Database, day: string, title: string | null, venue: string | null, own: ReadonlySet<string>): ListedEvent[] {
  const events = db
    .query(
      `SELECT id, title, starts_at AS startsAt, time_kind AS timeKind, venue_name AS venueName, source
       FROM listable_event WHERE starts_at >= ? AND starts_at < ? ORDER BY starts_at, id`,
    )
    .all(startOfDayIst(day), startOfDayIst(addDaysToDate(day, 1))) as ListedEvent[];
  return events
    .flatMap((event) => {
      const byTitle = title === null ? 0 : titleLikeness(title, event.title);
      const byVenue = venueSimilarity(venue, event.venueName);
      const alike = byTitle >= TITLE_THRESHOLD || byVenue >= LIKE_VENUE;
      return alike && !own.has(event.id) ? [{ event, score: byTitle + byVenue }] : [];
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, REPEATS_SHOWN)
    .map(({ event }) => event);
}

/** The host as we know it: by its Instagram name, else as the last approved post of the same name had it, else as typed. */
function knownHost(db: Database, typed: string): string {
  const handle = normalizeHandle("instagram", typed);
  const row = (db.query("SELECT name FROM organiser WHERE lower(instagram) = ? LIMIT 1").get(handle) ??
    db
      .query(
        `SELECT o.name FROM post p JOIN post_event pe ON pe.post_id = p.id JOIN event e ON e.id = pe.event_id
         JOIN organiser o ON o.id = e.organiser_id WHERE lower(p.host) = lower(?) ORDER BY pe.event_id DESC LIMIT 1`,
      )
      .get(typed)) as { name: string } | null;
  return row?.name ?? typed;
}

/** Whether an ad's host is an Instagram name, and not the name of a page. */
const isInstagramName = (db: Database, host: string): boolean =>
  db.query("SELECT 1 FROM ad_host WHERE instagram = ?1 UNION ALL SELECT 1 FROM instagram_account WHERE name = ?1").get(host) !== null;

/**
 * Where the form's link starts when the words of the post hold none. A sender's own link is it, unless it is only the post. The account of the
 * host is it when we know that the name is one: a plain name that somebody typed on the website can be a stranger's account.
 */
function startLink(db: Database, post: Post): string {
  const link = linkOf(post);
  if (isSent(post) && (hostApp(link) !== "instagram" || normalizeHandle("instagram", link) !== null)) return link;
  const isAccount = isSent(post)
    ? /^@|instagram\.com\//i.test(post.host) || isInstagramName(db, post.host)
    : link.startsWith("https://www.instagram.com/") || (isAd(post) && isInstagramName(db, post.host));
  const handle = isAccount ? normalizeHandle("instagram", post.host) : null;
  return handle === null ? "" : `https://www.instagram.com/${handle}/`;
}

function waitingView(db: Database, post: Post, now: Date) {
  const { dates, ...facts } = readPost(post);
  const events = postEvents(db, post.id);
  const own = new Set(events.map((event) => event.id));
  const addedDays = new Set(events.map((event) => istCalendarDate(new Date(event.startsAt))));
  return {
    id: post.id,
    url: linkOf(post),
    isAd: isAd(post),
    /** What the sender added, when it came from the website. */
    sent: sentWith(db, post.id),
    host: post.host,
    postedAt: post.postedAt,
    caption: post.caption,
    facts,
    /** What the form starts from besides the facts. */
    hostName: knownHost(db, post.host),
    link: facts.link?.value ?? adLink(post) ?? startLink(db, post),
    category: classify([], facts.title?.value ?? "", [], facts.venue?.value ?? null),
    dates: dates.map((date) => ({
      ...date,
      over: isOver(date, now),
      added: addedDays.has(date.day),
      repeats: repeatsOn(db, date.day, facts.title?.value ?? null, facts.venue?.value ?? null, own),
    })),
    events,
  };
}

/** The waiting posts, the soonest date to come first, then those with no date, then those whose dates are over. And the last decided. */
export function listPosts(db: Database, now: Date) {
  const waiting = waitingPosts(db).map((post) => waitingView(db, post, now));
  const place = ({ dates }: (typeof waiting)[number]): string => {
    const next = dates.find((date) => !date.over && !date.added);
    if (next !== undefined) return next.startsAt ?? startOfDayIst(next.day);
    return dates.some((date) => date.over) ? "b" : "a"; // after every ISO instant
  };
  return {
    waiting: waiting.sort((a, b) => place(a).localeCompare(place(b)) || a.id.localeCompare(b.id)),
    decided: decidedPosts(db, DECIDED_SHOWN).map((post) => ({
      id: post.id,
      url: linkOf(post),
      isAd: isAd(post),
      host: post.host,
      state: post.state,
      decidedAt: post.decidedAt,
      title: readPost(post).title?.value ?? null,
      events: postEvents(db, post.id),
    })),
  };
}

const addBody = z.strictObject({
  url: z.string().trim().min(1).max(1000),
  host: z.string().trim().min(1).max(120),
  caption: z.string().max(10_000),
  /** The India day it was posted. "This Saturday" and a date with no year count from it. */
  postedOn: z.string().refine((day) => /^\d{4}-\d{2}-\d{2}$/.test(day) && addDaysToDate(day, 0) === day, "a day is YYYY-MM-DD"),
});

export function addPostAction(db: Database, body: unknown, now: Date) {
  const { postedOn, ...post } = parseBody(addBody, body);
  if (postedOn > istCalendarDate(now)) throw bad("postedOn: that day is still to come");
  const result = addPost(db, { ...post, postedAt: startOfDayIst(postedOn) }, now);
  if (result.ok) return { id: result.id };
  if (result.error === "bad_url") throw bad("url: paste the whole link, with https://");
  throw new HttpError(409, `this post is here already: it is ${result.state}`);
}

/** Runs a decision on a post that is in the state it needs, so a second click changes nothing. */
function decide<T>(db: Database, id: string, from: PostState, step: (post: Post) => T): T {
  return db
    .transaction(() => {
      const post = postById(db, id);
      if (post === null) throw new HttpError(404, "no such post");
      if (post.state !== from) throw new HttpError(409, `this post is ${post.state} already`);
      return step(post);
    })
    .immediate();
}

const approveBody = z.looseObject({ keepWaiting: z.boolean().default(false) });

/**
 * Writes the event as if it was added by hand, and keeps which post it came from. The post waits on when it has another date to add. When
 * it does not, the host's waiting posts that say the same are rejected with it, and `rejected` is how many.
 */
export function approvePostAction(db: Database, id: string, body: unknown, now: Date) {
  // The rest is checked, strictly, by the writer of events added by hand.
  const { keepWaiting, ...event } = parseBody(approveBody, body);
  return decide(db, id, "waiting", (post) => {
    const before = postEvents(db, id);
    const made = createManualEventAction(db, event, now);
    const added = db.query("SELECT title, starts_at AS startsAt FROM event WHERE id = ?").get(made.eventId) as {
      title: string;
      startsAt: string;
    };
    if (before.some((held) => held.startsAt === added.startsAt && held.title === added.title)) {
      throw new HttpError(409, "this date of the post is added already");
    }
    linkPostEvent(db, id, made.eventId);
    if (keepWaiting) return { ...made, rejected: 0 };
    setPostState(db, id, "approved", now);
    return { ...made, rejected: rejectListed(db, post, now) };
  });
}

/** Closes a post whose other dates are not wanted. */
export function finishPostAction(db: Database, id: string, now: Date) {
  return decide(db, id, "waiting", (post) => {
    if (postEvents(db, id).length === 0) throw new HttpError(409, "nothing was added from this post: add an event or reject it");
    setPostState(db, id, "approved", now);
    return { id, rejected: rejectListed(db, post, now) };
  });
}

export function rejectPostAction(db: Database, id: string, now: Date) {
  return decide(db, id, "waiting", () => {
    if (postEvents(db, id).length > 0) throw new HttpError(409, "an event was added from this post: say it is done instead");
    setPostState(db, id, "rejected", now);
    return { id };
  });
}

export function reopenPostAction(db: Database, id: string, now: Date) {
  return decide(db, id, "rejected", () => {
    setPostState(db, id, "waiting", now);
    return { id };
  });
}

// ---- the Instagram accounts we read ----

export const listAccounts = (db: Database, now: Date) => ({ accounts: instagramAccounts(db), stale: countStaleAccounts(db, now) });

const accountsBody = z.strictObject({ names: z.string().trim().min(1).max(10_000) });

export const addAccountsAction = (db: Database, body: unknown, now: Date) => addAccounts(db, parseBody(accountsBody, body).names, now);

export function removeAccountAction(db: Database, name: string): void {
  if (!removeAccount(db, name)) throw new HttpError(404, "no such account");
}

/** The accounts this process is reading now, so a second click never pays for the same answer twice. */
const reading = new Set<string>();

/** Reads one account now. A failure of the account itself is an answer. One that would stop every account is a 503. */
export async function readAccountAction({ token, ...reader }: Omit<Reader, "token"> & { token?: string | null }, name: string) {
  if (!token) throw new HttpError(503, "Reading is off: TREG_TOKEN is not set on the admin process");
  if (!instagramAccounts(reader.db).some((account) => account.name === name)) throw new HttpError(404, "no such account");
  if (reading.has(name)) throw new HttpError(409, `${name} is being read already`);
  reading.add(name);
  try {
    const result = await readAccount({ ...reader, token }, name);
    if (!result.ok && result.stop) throw new HttpError(503, result.failure);
    return result;
  } finally {
    reading.delete(name);
  }
}

// ---- the advertisers found in ads ----

export const listAdHosts = (db: Database) => ({ hosts: adHosts(db), failed: failedSearches(db) });

const followBody = z.strictObject({ instagram: z.string().trim().min(1).max(300) });

/** Adds the advertiser's account to those we read. The page then reads it, as for an account that was pasted. */
export function followAdHostAction(db: Database, pageId: string, body: unknown, now: Date) {
  const result = followAdHost(db, pageId, parseBody(followBody, body).instagram, now);
  if (!("error" in result)) return result;
  if (result.error === "unknown") throw new HttpError(404, "no such advertiser");
  throw bad("instagram: one account name, or the link to its profile");
}

/** "Not for us", and its undo. */
export function rejectAdHostAction(db: Database, pageId: string, at: Date | null) {
  if (!setAdHostRejected(db, pageId, at)) throw new HttpError(404, "no such advertiser");
  return { pageId };
}
