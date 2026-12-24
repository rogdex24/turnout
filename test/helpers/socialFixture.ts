import type { Database } from "bun:sqlite";
import type { Gender } from "@turnout/contract/profile";
import { putEvent } from "../../src/ingestion/putEvent.js";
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
  /** Where Book goes. A WhatsApp or Instagram link makes it an event with no booking page. */
  url?: string;
  timeKind?: "timed" | "date-only";
}

/** A listed show: comedy, priced, at a placed venue. Rows go in directly so the sync's merging stays out of the way. */
export function seedShow(db: Database, show: SeedShow): string {
  const stamp = "2026-10-01T00:00:00.000Z";
  const venueId = `venue-${show.id}`;
  db.query(
    `INSERT OR IGNORE INTO venue (id, city_id, name, name_key, geocode_state, lat, lng, created_at, updated_at) VALUES (?, '00000000000000000000000hyd', ?, ?, 'resolved', 17.4165, 78.4392, ?, ?)`,
  ).run(venueId, `Hall ${show.id}`, `hall-${show.id}`, stamp, stamp);
  // A restricted source (BookMyShow) is disabled; a test that names one is a show from it under a partner agreement.
  if (show.source) db.query("UPDATE source SET terms_state = 'partner', is_enabled = 1 WHERE key = ? AND is_enabled = 0").run(show.source);
  putEvent(db, {
    id: show.id,
    source: show.source ?? "communitie",
    title: show.title ?? `Show ${show.id}`,
    startsAt: show.startsAt ?? SHOW_START,
    timeKind: show.timeKind ?? "timed",
    venueId,
    venueName: `Hall ${show.id}`,
    category: show.category ?? "comedy",
    priceMin: show.priceMin === undefined ? 999 : show.priceMin,
    ...(show.url === undefined ? {} : { url: show.url }),
    at: stamp,
  });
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
  const existing = db.query("SELECT member_id AS id FROM member_private WHERE phone = ?").get(phone) as { id: string } | null;
  const member = existing ?? createMember(db, phone, now);
  const gender = options.gender ?? "man";
  db.query("UPDATE member_private SET first_name = ?, gender = ?, photo_key = ? WHERE member_id = ?").run(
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
