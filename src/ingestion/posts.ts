/**
 * The hosts' posts and ads that wait for a person (`post`, `post_event`). `addPost` is the one way in, for the admin's form and for
 * the reader of Instagram (`instagram.ts`) and of ads (`ads.ts`). Nothing here publishes: the admin writes an event only when a person approves what was read.
 */
import type { Database } from "bun:sqlite";
import { normalizeHandle } from "@turnout/contract/profile";
import { ulid } from "../utils/ulid.js";
import { readCaption } from "./caption.js";

export type PostState = "waiting" | "approved" | "rejected";

export interface Post {
  id: string;
  url: string;
  /** The Instagram name or the host's name, as typed. */
  host: string;
  /** As pasted. The facts are read out of it each time (`caption.ts`), so a better reader improves the posts already waiting. */
  caption: string;
  postedAt: string;
  state: PostState;
  decidedAt: string | null;
}

export interface PostEvent {
  id: string;
  title: string;
  startsAt: string;
  venueName: string | null;
}

const INSTAGRAM_POST = /^https?:\/\/(?:www\.|m\.)?instagram\.com\/(?!share\/)(?:[^/?#]+\/)?(?:p|reel|reels|tv)\/([\w-]+)/i;
const TRACKING = /^(?:utm_.*|igsh|igshid|fbclid|gclid)$/i;

/** One address per post, however it was shared. Null when it is not a web address. */
export function canonicalPostUrl(typed: string): string | null {
  const text = typed.trim();
  const code = INSTAGRAM_POST.exec(text)?.[1];
  if (code !== undefined) return `https://www.instagram.com/p/${code}/`;
  if (!/^https?:\/\//i.test(text) || !URL.canParse(text)) return null;
  const url = new URL(text);
  url.hash = "";
  for (const name of [...url.searchParams.keys()]) if (TRACKING.test(name)) url.searchParams.delete(name);
  return url.href;
}

export type AddPostResult = { ok: true; id: string } | { ok: false; error: "bad_url" } | { ok: false; error: "known"; state: PostState };

/** Puts a post in the queue. The same post twice is one row, and the answer says what became of it. */
export function addPost(db: Database, post: Pick<Post, "url" | "host" | "caption" | "postedAt">, now: Date): AddPostResult {
  const url = canonicalPostUrl(post.url);
  if (url === null) return { ok: false, error: "bad_url" };
  const id = ulid(now);
  const { changes } = db
    .query(
      `INSERT INTO post (id, url, host, caption, posted_at, state, created_at) VALUES (?, ?, ?, ?, ?, 'waiting', ?)
       ON CONFLICT(url) DO NOTHING`,
    )
    .run(id, url, post.host.trim(), post.caption, post.postedAt, now.toISOString());
  if (changes > 0) return { ok: true, id };
  const { state } = db.query("SELECT state FROM post WHERE url = ?").get(url) as { state: PostState };
  return { ok: false, error: "known", state };
}

const POST = "SELECT id, url, host, caption, posted_at AS postedAt, state, decided_at AS decidedAt FROM post";

/** The ads of an advertiser a person said no to are left out here and stay in the table, so taking the no back brings them back. */
export const waitingPosts = (db: Database) =>
  db
    .query(
      `${POST} WHERE state = 'waiting' AND NOT (
         instr(url, ?) = 1
         AND EXISTS (SELECT 1 FROM ad_host WHERE post.host IN (name, instagram) AND rejected_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM ad_host WHERE post.host IN (name, instagram) AND rejected_at IS NULL)
       ) ORDER BY id`,
    )
    .all(adUrl("")) as Post[];

export const decidedPosts = (db: Database, limit: number) =>
  db.query(`${POST} WHERE state <> 'waiting' ORDER BY decided_at DESC, id DESC LIMIT ?`).all(limit) as Post[];

export const postById = (db: Database, id: string) => db.query(`${POST} WHERE id = ?`).get(id) as Post | null;

export const hasPost = (db: Database, url: string) => db.query("SELECT 1 FROM post WHERE url = ?").get(url) !== null;

/**
 * The posts and ads of a host, in any state, by its Instagram name or its page's name. The host of a post is as someone typed it: "@Name",
 * or a link to the profile. A host found in ads can have some under each of its two names (`ad_host`).
 */
export function postsByHost(db: Database, host: string): Post[] {
  const pages = db.query("SELECT name, instagram FROM ad_host WHERE lower(name) = lower(?1) OR instagram = lower(?1)").all(host) as {
    name: string;
    instagram: string | null;
  }[];
  const known = [host, ...pages.flatMap(({ name, instagram }) => [name, instagram ?? name])];
  const names = new Set(known.map((name) => name.toLowerCase()));
  return (
    (
      db
        .query(`${POST} WHERE EXISTS (SELECT 1 FROM json_each(?) WHERE instr(lower(post.host), lower(value)) > 0)`)
        // As they are written: SQLite lowers a to z only, so "café" would not find "CAFÉ".
        .all(JSON.stringify(known)) as Post[]
    ).filter((post) => names.has(post.host.toLowerCase()) || names.has(normalizeHandle("instagram", post.host) ?? ""))
  );
}

// ---- ads ----

export const adUrl = (id: string) => `https://www.facebook.com/ads/library/?id=${id}`;

/** Whether it came from an ad (`ads.ts`). The address says so, so no column has to. */
export const isAd = ({ url }: Pick<Post, "url">) => url.startsWith(adUrl(""));

const AD_LINK = /\nLink: (https:\/\/\S+)$/;

/** An ad's words with where it leads on a last line of its own. */
export const withAdLink = (words: string, link: string | null) => (link === null ? words : `${words}\nLink: ${link}`);

/** The page an ad leads to, or null. */
export const adLink = (post: Pick<Post, "url" | "caption">) => (isAd(post) ? (AD_LINK.exec(post.caption)?.[1] ?? null) : null);

/** What the host wrote, without the line we added. */
export const wordsOf = (post: Pick<Post, "url" | "caption">) => (isAd(post) ? post.caption.replace(AD_LINK, "") : post.caption);

/** The facts in a post or an ad. The start day of an ad is known only roughly, so its "today" is not a day. */
export const readPost = (post: Pick<Post, "url" | "caption" | "postedAt">) => readCaption(post.caption, post.postedAt, isAd(post));

/** The events made from a post, earliest first. */
export const postEvents = (db: Database, postId: string) =>
  db
    .query(
      `SELECT e.id, e.title, e.starts_at AS startsAt, v.name AS venueName
       FROM post_event p JOIN event e ON e.id = p.event_id LEFT JOIN venue v ON v.id = e.venue_id
       WHERE p.post_id = ? ORDER BY e.starts_at, e.id`,
    )
    .all(postId) as PostEvent[];

export function linkPostEvent(db: Database, postId: string, eventId: string): void {
  db.query("INSERT INTO post_event (post_id, event_id) VALUES (?, ?)").run(postId, eventId);
}

/** Moves a post on, or back to waiting. The row is its own record of when a person decided. */
export function setPostState(db: Database, id: string, state: PostState, now: Date): void {
  db.query("UPDATE post SET state = ?, decided_at = ? WHERE id = ?").run(state, state === "waiting" ? null : now.toISOString(), id);
}
