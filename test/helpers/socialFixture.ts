import type { Database } from "bun:sqlite";
import type { Gender } from "@turnout/contract/profile";
import { createMember } from "../../src/social/members.js";
import { insertSession } from "../../src/social/sessions.js";
import { PHONES } from "../appHelpers.js";

export const SHOW_START = "2026-11-10T14:00:00.000Z";

export interface SeedShow {
  id: string;
  title?: string;
  startsAt?: string;
  category?: string;
  priceMin?: number | null;
  source?: string;
  dedupeGroupId?: string | null;
  timeKind?: "timed" | "date-only";
}

/** A listed show: comedy, priced, at a placed venue. Rows go in directly so the sync's merging stays out of the way. */
export function seedShow(db: Database, show: SeedShow): string {
  const stamp = "2026-10-01T00:00:00.000Z";
  const venueId = `venue-${show.id}`;
  db.query(
    `INSERT OR IGNORE INTO venue (id, city_id, name, name_key, geocode_state, lat, lng, created_at, updated_at) VALUES (?, '00000000000000000000000hyd', ?, ?, 'resolved', 17.4165, 78.4392, ?, ?)`,
  ).run(venueId, `Hall ${show.id}`, `hall-${show.id}`, stamp, stamp);
  db.query(
    `INSERT INTO event (id, source, source_event_id, source_slot_id, title, starts_at, time_kind, venue_id, venue_name, category, price_min, is_free,
       dedupe_group_id, source_url, content_hash, first_seen_at, last_seen_at, last_seen_run_id, updated_at)
     VALUES (?, ?, ?, '0', ?, ?, ?, ?, ?, ?, ?, 0, ?, ?, 'h', ?, ?, 'run', ?)`,
  ).run(
    show.id,
    show.source ?? "communitie",
    show.id,
    show.title ?? `Show ${show.id}`,
    show.startsAt ?? SHOW_START,
    show.timeKind ?? "timed",
    venueId,
    `Hall ${show.id}`,
    show.category ?? "comedy",
    show.priceMin === undefined ? 999 : show.priceMin,
    show.dedupeGroupId ?? null,
    `https://example.test/${show.id}`,
    stamp,
    stamp,
    stamp,
  );
  return show.id;
}

export interface SeedMember {
  gender?: Gender;
  name?: string;
  photo?: boolean;
  /** Which of the fictional numbers the member has, so a route test can sign in as them. */
  phoneIndex?: number;
}

let counter = 0;

/** A member with a profile and a photo. Phones are in the fictional 555-01xx range. */
export function seedMember(db: Database, now: Date, options: SeedMember = {}): string {
  const index = options.phoneIndex ?? counter++ % PHONES.length;
  const phone = PHONES[index] as string;
  const existing = db.query("SELECT id FROM member WHERE phone_e164 = ?").get(phone) as { id: string } | null;
  const member = existing ?? createMember(db, phone, now);
  const gender = options.gender ?? "man";
  db.query("UPDATE profile SET first_name = ?, gender = ?, photo_key = ? WHERE member_id = ?").run(
    options.name ?? `Member${index}`,
    gender,
    options.photo === false ? null : `photos/${member.id}.jpg`,
    member.id,
  );
  return member.id;
}

let sessions = 0;

/** A session row for the member, so a device can point at it. */
export function seedSession(db: Database, memberId: string, now: Date): string {
  const id = `session-${sessions++}-${memberId}`;
  insertSession(db, { id, memberId, refreshHash: `hash-${id}`, now, refreshDays: 30 });
  return id;
}
