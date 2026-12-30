/**
 * The hosts' posts that wait for a person (`post`, `post_event`). `addPost` is the one way in, for the admin's form and for
 * the reader of Instagram (`instagram.ts`). Nothing here publishes: the admin writes an event only when a person approves what was read.
 */
import type { Database } from "bun:sqlite";
import { normalizeHandle } from "@turnout/contract/profile";
import { ulid } from "../utils/ulid.js";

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

export const waitingPosts = (db: Database) => db.query(`${POST} WHERE state = 'waiting' ORDER BY id`).all() as Post[];

export const decidedPosts = (db: Database, limit: number) =>
  db.query(`${POST} WHERE state <> 'waiting' ORDER BY decided_at DESC, id DESC LIMIT ?`).all(limit) as Post[];

export const postById = (db: Database, id: string) => db.query(`${POST} WHERE id = ?`).get(id) as Post | null;

export const hasPost = (db: Database, url: string) => db.query("SELECT 1 FROM post WHERE url = ?").get(url) !== null;

/** The posts of an Instagram account, in any state. The host is as someone typed it: "@Name", or a link to the profile. */
export const postsByHandle = (db: Database, handle: string) =>
  (db.query(`${POST} WHERE instr(lower(host), ?) > 0`).all(handle) as Post[]).filter(
    (post) => normalizeHandle("instagram", post.host) === handle,
  );

/** The events made from a post, earliest first. */
export const postEvents = (db: Database, postId: string) =>
  db
    .query(
      `SELECT e.id, e.title, e.starts_at AS startsAt FROM post_event p JOIN event e ON e.id = p.event_id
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
