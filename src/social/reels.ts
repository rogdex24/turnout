import type { Database } from "bun:sqlite";
import type { Reel } from "@turnout/contract/app/reels";
import { ulid } from "../utils/ulid.js";

export const REEL_PAGE = 10;

interface ReelQueryRow {
  id: string;
  shortcode: string;
  show_id: string;
  show_title: string;
  starts_at: string;
  saved: number;
}

/**
 * The feed: reels whose show is listed and still to come, newest reel first, one page after the cursor (a reel id). A show that
 * drops out of the listing takes its reels with it, so the feed never leads to a show the app cannot open.
 */
export function listReels(
  db: Database,
  memberId: string,
  after: string | undefined,
  now: Date,
  limit = REEL_PAGE,
): { reels: Reel[]; next: string | null } {
  const rows = db
    .query(
      `SELECT r.id, r.shortcode, e.id AS show_id, e.title AS show_title, e.starts_at,
              EXISTS (SELECT 1 FROM reel_save s WHERE s.reel_id = r.id AND s.member_id = ?1) AS saved
       FROM reel r JOIN listable_event e ON e.id = r.event_id
       WHERE e.starts_at > ?2 AND (?3 IS NULL OR r.id < ?3)
       ORDER BY r.id DESC LIMIT ?4`,
    )
    .all(memberId, now.toISOString(), after ?? null, limit + 1) as ReelQueryRow[];
  const page = rows.slice(0, limit);
  return {
    reels: page.map((row) => ({
      id: row.id,
      source: "instagram",
      shortcode: row.shortcode,
      showId: row.show_id,
      showTitle: row.show_title,
      startsAt: row.starts_at,
      saved: row.saved === 1,
    })),
    next: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/** Saves or unsaves a reel for a member. False when there is no such reel; a repeat is fine. */
export function setReelSaved(db: Database, memberId: string, reelId: string, saved: boolean, now: Date): boolean {
  if (db.query("SELECT 1 FROM reel WHERE id = ?").get(reelId) === null) return false;
  if (saved)
    db.query("INSERT OR IGNORE INTO reel_save (member_id, reel_id, created_at) VALUES (?, ?, ?)").run(memberId, reelId, now.toISOString());
  else db.query("DELETE FROM reel_save WHERE member_id = ? AND reel_id = ?").run(memberId, reelId);
  return true;
}

/** Adds an Instagram reel to a show, or returns the existing id when that reel is already in. */
export function addReel(db: Database, eventId: string, shortcode: string, now: Date): string {
  const existing = db.query("SELECT id FROM reel WHERE source = 'instagram' AND shortcode = ?").get(shortcode) as { id: string } | null;
  if (existing) return existing.id;
  const id = ulid(now);
  db.query("INSERT INTO reel (id, event_id, source, shortcode, created_at) VALUES (?, ?, 'instagram', ?, ?)").run(
    id,
    eventId,
    shortcode,
    now.toISOString(),
  );
  return id;
}
