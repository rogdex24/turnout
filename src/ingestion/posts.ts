/**
 * The hosts' posts and ads that wait for a person (`post`, `post_event`). `addPost` is the one way in, for the admin's form and for
 * the reader of Instagram (`instagram.ts`) and of ads (`ads.ts`), and `sendPost` the one for a host on the website. Nothing here publishes: the admin writes an event only when a person approves what was read.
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

/** Null when a post has that address already. */
function addPostRow(db: Database, post: Pick<Post, "url" | "host" | "caption" | "postedAt">, now: Date): string | null {
  const id = ulid(now);
  const { changes } = db
    .query(
      `INSERT INTO post (id, url, host, caption, posted_at, state, created_at) VALUES (?, ?, ?, ?, ?, 'waiting', ?)
       ON CONFLICT(url) DO NOTHING`,
    )
    .run(id, post.url, post.host.trim(), post.caption, post.postedAt, now.toISOString());
  return changes > 0 ? id : null;
}

export type AddPostResult = { ok: true; id: string } | { ok: false; error: "bad_url" } | { ok: false; error: "known"; state: PostState };

/** Puts a post in the queue. The same post twice is one row, and the answer says what became of it. */
export function addPost(db: Database, post: Pick<Post, "url" | "host" | "caption" | "postedAt">, now: Date): AddPostResult {
  const url = canonicalPostUrl(post.url);
  if (url === null) return { ok: false, error: "bad_url" };
  const id = addPostRow(db, { ...post, url }, now);
  if (id !== null) return { ok: true, id };
  const { state } = db.query("SELECT state FROM post WHERE url = ?").get(url) as { state: PostState };
  return { ok: false, error: "known", state };
}

const POST = "SELECT id, url, host, caption, posted_at AS postedAt, state, decided_at AS decidedAt FROM post";

/** The ads of an advertiser a person said no to are left out here and stay in the table, so taking the no back brings them back. */
export const waitingPosts = (db: Database) =>
  db
    .query(
      `${POST} WHERE state = 'waiting' AND NOT (
         instr(url, ?) = 1 AND instr(url, ?) = 0
         AND EXISTS (SELECT 1 FROM ad_host WHERE post.host IN (name, instagram) AND rejected_at IS NOT NULL)
         AND NOT EXISTS (SELECT 1 FROM ad_host WHERE post.host IN (name, instagram) AND rejected_at IS NULL)
       ) ORDER BY id`,
    )
    .all(adUrl(""), SENT) as Post[];

export const decidedPosts = (db: Database, limit: number) =>
  db.query(`${POST} WHERE state <> 'waiting' ORDER BY decided_at DESC, id DESC LIMIT ?`).all(limit) as Post[];

export const postById = (db: Database, id: string) => db.query(`${POST} WHERE id = ?`).get(id) as Post | null;

export const hasPost = (db: Database, url: string) => db.query("SELECT 1 FROM post WHERE url = ?").get(url) !== null;

/**
 * The posts and ads of a host, in any state, by its Instagram name or its page's name. The host of a post is as someone typed it: "@Name",
 * or a link to the profile. A host found in ads can have some under each of its two names (`ad_host`). What a stranger sent under that name
 * counts only once a person approved it, so a copy can neither keep the host's real post out nor be rejected with it.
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
    ).filter(
      (post) =>
        (names.has(post.host.toLowerCase()) || names.has(normalizeHandle("instagram", post.host) ?? "")) &&
        (post.state === "approved" || !isSent(post)),
    )
  );
}

// ---- sent from the website ----

/** `canonicalPostUrl` strips a fragment, so no other post has this in its address, and the link still opens. */
const SENT = "#sent-";

/** Whether a host sent it from the website, or somebody who says so. The address says it, as it does for an ad. */
export const isSent = ({ url }: Pick<Post, "url">) => url.includes(SENT);

/** The page a post links to. For everything a person opens or copies, because the mark holds the code of the sender's private page. */
export const linkOf = ({ url }: Pick<Post, "url">) => url.replace(/#sent-.*$/, "");

export interface SentPost {
  /** The address of the sender's private page. */
  code: string;
  url: string;
  host: string;
  caption: string;
  findUs: string | null;
  comesAlone: string | null;
}

/**
 * Puts a post that a host sent in the queue, with what they added. Its address is marked, because `post.url` is unique and the reader of
 * Instagram skips an address it knows: without the mark a stranger could send a real post with false words and keep the true one out. The
 * same code again changes nothing. False when the link is not one.
 */
export function sendPost(db: Database, { code, url: typed, host, caption, findUs, comesAlone }: SentPost, now: Date): boolean {
  const url = canonicalPostUrl(typed);
  if (url === null) return false;
  return db
    .transaction(() => {
      if (sentByCode(db, code) !== null) return true;
      const added = addPostRow(db, { url: `${url}${SENT}${code}`, host, caption, postedAt: now.toISOString() }, now);
      db.query("INSERT INTO post_sent (post_id, code, find_us, comes_alone) VALUES (?, ?, ?, ?)").run(added, code, findUs, comesAlone);
      return true;
    })
    .immediate();
}

const SENT_WITH = "SELECT post_id AS postId, find_us AS findUs, comes_alone AS comesAlone FROM post_sent";

type SentWith = Pick<SentPost, "findUs" | "comesAlone">;

/** What the sender added to a post, or null when it did not come from the website. */
export function sentWith(db: Database, postId: string): SentWith | null {
  const row = db.query(`${SENT_WITH} WHERE post_id = ?`).get(postId) as SentWith | null;
  return row && { findUs: row.findUs, comesAlone: row.comesAlone };
}

/** The post behind a private page, with the link as it was sent. */
export function sentByCode(db: Database, code: string): (Post & SentWith) | null {
  const row = db.query(`${SENT_WITH} WHERE code = ?`).get(code) as (SentWith & { postId: string }) | null;
  const post = row && postById(db, row.postId);
  return post && row ? { ...post, url: linkOf(post), findUs: row.findUs, comesAlone: row.comesAlone } : null;
}

export const countWaitingSent = (db: Database): number =>
  (db.query("SELECT COUNT(*) AS n FROM post_sent s JOIN post p ON p.id = s.post_id WHERE p.state = 'waiting'").get() as { n: number }).n;

/** Deletes what was sent before `cutoff` and came to nothing. The privacy notice promises it. */
export function deleteUnusedSent(db: Database, cutoff: string): void {
  db.transaction(() => {
    const unused = db
      .query(
        `SELECT p.id FROM post_sent s JOIN post p ON p.id = s.post_id
         WHERE p.state <> 'approved' AND p.created_at < ? AND NOT EXISTS (SELECT 1 FROM post_event e WHERE e.post_id = p.id)`,
      )
      .all(cutoff) as { id: string }[];
    for (const { id } of unused) {
      db.query("DELETE FROM post_sent WHERE post_id = ?").run(id);
      db.query("DELETE FROM post WHERE id = ?").run(id);
    }
  }).immediate();
}

// ---- ads ----

export const adUrl = (id: string) => `https://www.facebook.com/ads/library/?id=${id}`;

/** Whether it came from an ad (`ads.ts`). The address says so, so no column has to. A host can send a link to an ad, and that is a sent post. */
export const isAd = (post: Pick<Post, "url">) => post.url.startsWith(adUrl("")) && !isSent(post);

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
