import type { Database } from "bun:sqlite";
import type { Reel } from "@turnout/contract/app/reels";
import { istCalendarDate, startOfDayIst } from "../utils/time.js";
import { ulid } from "../utils/ulid.js";

export const REEL_PAGE = 10;

interface ReelQueryRow {
  id: string;
  shortcode: string;
  event_id: string;
  event_title: string;
  starts_at: string;
  time_kind: "timed" | "date-only";
  organiser_id: string | null;
  saved: number;
}

/**
 * True when event `e` is still to come: the feed shows no reel of a show that is over. A date-only event (stored at IST midnight as
 * a date anchor) stays in until its IST day ends, as in the catalogue. Takes `toComeBinds` as ?1 and ?2.
 */
export const TO_COME = `(e.starts_at > ?1 OR (e.time_kind = 'date-only' AND e.starts_at >= ?2))`;
export const toComeBinds = (now: Date): [string, string] => [now.toISOString(), startOfDayIst(istCalendarDate(now))];

/**
 * The feed: reels whose event is listed and still to come, newest reel first, one page after the cursor (a reel id). An event that
 * drops out of the listing takes its reels with it, so the feed never leads to an event the app cannot open.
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
      `SELECT r.id, r.shortcode, e.id AS event_id, e.title AS event_title, e.starts_at, e.time_kind, e.organiser_id,
              EXISTS (SELECT 1 FROM reel_save s WHERE s.reel_id = r.id AND s.member_id = ?3) AS saved
       FROM reel r JOIN listable_event e ON e.id = r.event_id
       WHERE r.unpublished_at IS NULL AND ${TO_COME} AND (?4 IS NULL OR r.id < ?4)
       ORDER BY r.id DESC LIMIT ?5`,
    )
    .all(...toComeBinds(now), memberId, after ?? null, limit + 1) as ReelQueryRow[];
  const page = rows.slice(0, limit);
  return {
    reels: page.map((row) => ({
      id: row.id,
      source: "instagram",
      shortcode: row.shortcode,
      eventId: row.event_id,
      eventTitle: row.event_title,
      startsAt: row.starts_at,
      isAllDay: row.time_kind === "date-only",
      hostId: row.organiser_id,
      saved: row.saved === 1,
    })),
    next: rows.length > limit ? (page.at(-1)?.id ?? null) : null,
  };
}

/**
 * Saves or unsaves a reel for a member. A save needs a reel the feed shows; an unsave only needs the reel to exist, so a member
 * can always take back a save. False when there is no such reel; a repeat is fine.
 */
export function setReelSaved(db: Database, memberId: string, reelId: string, saved: boolean, now: Date): boolean {
  const found = saved
    ? db
        .query(
          `SELECT 1 FROM reel r JOIN listable_event e ON e.id = r.event_id WHERE r.id = ?3 AND r.unpublished_at IS NULL AND ${TO_COME}`,
        )
        .get(...toComeBinds(now), reelId)
    : db.query("SELECT 1 FROM reel WHERE id = ?").get(reelId);
  if (found === null) return false;
  if (saved)
    db.query("INSERT OR IGNORE INTO reel_save (member_id, reel_id, created_at) VALUES (?, ?, ?)").run(memberId, reelId, now.toISOString());
  else db.query("DELETE FROM reel_save WHERE member_id = ? AND reel_id = ?").run(memberId, reelId);
  return true;
}

/** Adds an Instagram reel to an event, or returns the existing id when that reel is already in (publishing it again if it was taken down). */
export function addReel(db: Database, eventId: string, shortcode: string, now: Date): string {
  const existing = db.query("SELECT id FROM reel WHERE source = 'instagram' AND shortcode = ?").get(shortcode) as { id: string } | null;
  if (existing) {
    db.query("UPDATE reel SET unpublished_at = NULL WHERE id = ?").run(existing.id);
    return existing.id;
  }
  const id = ulid(now);
  db.query("INSERT INTO reel (id, event_id, source, shortcode, created_at) VALUES (?, ?, 'instagram', ?, ?)").run(
    id,
    eventId,
    shortcode,
    now.toISOString(),
  );
  return id;
}
