/**
 * Seeds a staging database with events and with members in every account state the app has to cope with, so the end-to-end flows
 * (Maestro on `e2e/mobile-server.ts`, or a person on the staging host) can sign in as any of them without setting anything up by hand.
 *
 *   bun scripts/seed-staging.ts --db data/staging.db [--files data/staging-files]
 *
 * It refuses to run with `TURNOUT_ENV=production`. Every number is a fictional `+1 202 555-01xx` one. Running it again gives the
 * same members and events under the same ids and puts each member back in the state below (their sessions end, so a signed-in
 * client signs in again). It prints the settings the server needs to accept these numbers: `TEST_PHONE_ALLOWLIST` and
 * `FAKE_UNDELIVERABLE_PHONES`. Real people never share a number with the seed because 555-01xx numbers are not assigned.
 *
 * The go-together states (handles, plans, groups, the live meet group) are on the tag `archive/go-together`. The members below
 * keep the numbers they had then.
 */
import type { Database } from "bun:sqlite";
import { deflateSync } from "node:zlib";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import type { Gender, GroupPref } from "@turnout/contract/profile";
import { resolveVenueId } from "../src/catalog/venue.js";
import { migrate } from "../src/migrate.js";
import { getMemberByPhone, type MemberStatus, recordConsent } from "../src/social/members.js";
import { addReel } from "../src/social/reels.js";
import { diskStore, type ObjectStore } from "../src/utils/objectStore.js";
import { openDb } from "../src/utils/openDb.js";

export type SeedState = "new" | "ready" | "suspended" | "stopped" | "banned" | "undeliverable";

export interface SeedMember {
  state: SeedState;
  /** The tail of the number: `+1202555` and these four digits. */
  line: string;
  firstName: string | null;
  gender: Gender | null;
  groupPref: GroupPref;
  photo: boolean;
  consent: boolean;
  status: MemberStatus;
  statusReason?: string;
  /** No member row at all: the number only exists as a sign-in the fake sender cannot deliver. */
  noRow?: boolean;
}

const full = { photo: true, consent: true, status: "active" } as const;

/** One entry per state. The number is `+1202555` plus `line`. */
export const SEED_MEMBERS: readonly SeedMember[] = [
  { state: "new", line: "0101", firstName: null, gender: null, groupPref: "open", photo: false, consent: false, status: "active" },
  { state: "ready", line: "0104", firstName: "Chitra", gender: "woman", groupPref: "open", ...full },
  {
    state: "suspended",
    line: "0110",
    firstName: "Indu",
    gender: "woman",
    groupPref: "open",
    ...full,
    status: "suspended",
    statusReason: "operator",
  },
  { state: "stopped", line: "0111", firstName: "Jai", gender: "man", groupPref: "open", ...full, status: "stopped" },
  {
    state: "banned",
    line: "0112",
    firstName: "Kavya",
    gender: "woman",
    groupPref: "open",
    ...full,
    status: "banned",
    statusReason: "operator",
  },
  {
    state: "undeliverable",
    line: "0113",
    firstName: null,
    gender: null,
    groupPref: "open",
    photo: false,
    consent: false,
    status: "active",
    noRow: true,
  },
];

export const seedPhone = (member: SeedMember): string => `+1202555${member.line}`;
export const SEED_PHONES: readonly string[] = SEED_MEMBERS.map(seedPhone);
/** The number the fake sender reports as unreachable on WhatsApp. */
export const UNDELIVERABLE_PHONE: string = SEED_MEMBERS.filter((member) => member.state === "undeliverable").map(seedPhone)[0] as string;

export const SEED_SHOW_IDS = {
  in2Days: "seed-show-t2d",
  in26Hours: "seed-show-t26h",
  in2Hours: "seed-show-t2h",
} as const;

/** The member id for a seeded number: fixed, so a second run changes nothing about who is who. */
const seedMemberId = (index: number): string => `01seed${String(index + 1).padStart(20, "0")}`;

function crc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (const byte of bytes) {
    let c = (crc ^ byte) & 0xff;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crc = (crc >>> 8) ^ c;
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Uint8Array): Buffer {
  const out = Buffer.alloc(12 + data.length);
  out.writeUInt32BE(data.length, 0);
  out.write(type, 4, "ascii");
  Buffer.from(data).copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8 + data.length)), 8 + data.length);
  return out;
}

/** A flat-colour picture, a different colour per member, so seeded photos are told apart. */
async function seedPhoto(index: number): Promise<Uint8Array> {
  const side = 64;
  const colour = [(index * 53 + 40) % 256, (index * 97 + 90) % 256, (index * 29 + 150) % 256];
  const raw = Buffer.alloc((side * 3 + 1) * side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) raw.set(colour, y * (side * 3 + 1) + 1 + x * 3);
  const header = Buffer.alloc(13);
  header.writeUInt32BE(side, 0);
  header.writeUInt32BE(side, 4);
  header[8] = 8;
  header[9] = 2;
  const png = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", header),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
  return new Bun.Image(png).jpeg({ quality: 80 }).bytes();
}

export interface SeededMember {
  state: SeedState;
  phone: string;
  /** Null for the number that has no account until it first signs in. */
  id: string | null;
}

export interface SeededShow {
  id: string;
  title: string;
  startsAt: string;
}

export interface SeedResult {
  members: SeededMember[];
  shows: SeededShow[];
}

const HOUR = 60 * 60 * 1000;

/** Three priced events at a placed venue, at T+2d, T+26h and T+2h. */
function seedShows(db: Database, now: Date): SeededShow[] {
  const venueId = resolveVenueId(db, { name: "Seed Hall", area: "other", latitude: 17.4216, longitude: 78.4482 });
  if (venueId === null) throw new Error("the seed venue could not be placed");
  const at = now.toISOString();
  const shows = [
    { id: SEED_SHOW_IDS.in2Days, title: "Seed comedy night", category: "comedy", hours: 48 },
    { id: SEED_SHOW_IDS.in26Hours, title: "Seed live music", category: "music", hours: 26 },
    { id: SEED_SHOW_IDS.in2Hours, title: "Seed theatre evening", category: "theatre", hours: 2 },
  ];
  const upsert = db.query(
    `INSERT INTO event (id, source_event_id, source_slot_id, title, starts_at, venue_id, venue_name, category, is_free, price_min, source_url,
       content_hash, first_seen_at, last_seen_at, last_seen_run_id, updated_at)
     VALUES (?1, ?1, 's', ?2, ?3, ?4, 'Seed Hall', ?5, 0, 799, 'https://example.com/e', 'seed', ?6, ?6, 'seed', ?6)
     ON CONFLICT(id) DO UPDATE SET title = excluded.title, starts_at = excluded.starts_at, venue_id = excluded.venue_id, category = excluded.category,
       last_seen_at = excluded.last_seen_at, updated_at = excluded.updated_at`,
  );
  return shows.map((show) => {
    const startsAt = new Date(now.getTime() + show.hours * HOUR).toISOString();
    upsert.run(show.id, show.title, startsAt, venueId, show.category, at);
    return { id: show.id, title: show.title, startsAt };
  });
}

/**
 * Public promo reels from Hyderabad venues and performers, spread over the seeded shows, so the Reels tab has a feed to swipe. Only the
 * shortcode is stored; the video stays on Instagram and plays through its embed.
 */
export const SEED_REELS: readonly { showId: string; shortcode: string }[] = [
  { showId: SEED_SHOW_IDS.in2Days, shortcode: "DAAbb2hvF0e" },
  { showId: SEED_SHOW_IDS.in2Days, shortcode: "C_ScmAcPM99" },
  { showId: SEED_SHOW_IDS.in26Hours, shortcode: "DLW4KDoyUaS" },
  { showId: SEED_SHOW_IDS.in2Hours, shortcode: "DHnx26Lt8QB" },
  { showId: SEED_SHOW_IDS.in26Hours, shortcode: "DCle2G_Nwt7" },
  { showId: SEED_SHOW_IDS.in2Hours, shortcode: "DDmY1TFzmSV" },
  { showId: SEED_SHOW_IDS.in26Hours, shortcode: "DCBu1bjPoLG" },
];

/** Puts one member back in their state: the member row, the profile and photo, consent, and no sessions. */
async function upsertMember(db: Database, store: ObjectStore, entry: SeedMember, index: number, now: Date): Promise<SeededMember> {
  const at = now.toISOString();
  const phone = seedPhone(entry);
  if (entry.noRow) return { state: entry.state, phone, id: null };
  const id = getMemberByPhone(db, phone)?.id ?? seedMemberId(index);
  const photoKey = entry.photo ? `photos/${id}/seed.jpg` : null;
  if (photoKey !== null) await store.put(photoKey, await seedPhoto(index), "image/jpeg");

  db.transaction(() => {
    db.query(
      `INSERT INTO member (id, phone_e164, status, status_reason, phone_verified_at, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5, ?5)
       ON CONFLICT(id) DO UPDATE SET status = excluded.status, status_reason = excluded.status_reason, updated_at = excluded.updated_at`,
    ).run(id, phone, entry.status, entry.statusReason ?? null, at);
    db.query(
      `INSERT INTO profile (member_id, first_name, gender, group_pref, photo_key, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?6)
       ON CONFLICT(member_id) DO UPDATE SET first_name = excluded.first_name, gender = excluded.gender, group_pref = excluded.group_pref,
         photo_key = excluded.photo_key, updated_at = excluded.updated_at`,
    ).run(id, entry.firstName, entry.gender, entry.groupPref, photoKey, at);
    db.query("DELETE FROM consent_record WHERE member_id = ?").run(id);
    if (entry.consent) recordConsent(db, id, NOTICE_VERSION, now);
    db.query("DELETE FROM auth_session WHERE member_id = ?").run(id);
  })();
  return { state: entry.state, phone, id };
}

/**
 * Writes the events, the reels and the members. Safe to run again: members are matched by number and put back in their state, and
 * events by id and moved to the new offsets from `now`.
 */
export async function seedStaging(db: Database, store: ObjectStore, now: Date): Promise<SeedResult> {
  const shows = seedShows(db, now);
  // Added one millisecond apart and in reverse, so the feed (newest first) shows them in the list's order.
  for (const [index, reel] of [...SEED_REELS].reverse().entries())
    addReel(db, reel.showId, reel.shortcode, new Date(now.getTime() + index));
  const members: SeededMember[] = [];
  for (const [index, entry] of SEED_MEMBERS.entries()) members.push(await upsertMember(db, store, entry, index, now));
  return { members, shows };
}

if (import.meta.main) {
  const flag = (name: string): string | undefined => {
    const at = process.argv.indexOf(name);
    return at === -1 ? undefined : process.argv[at + 1];
  };
  if (process.env.TURNOUT_ENV === "production") {
    console.error("The staging seed does not run with TURNOUT_ENV=production.");
    process.exit(1);
  }
  const dbPath = flag("--db");
  if (dbPath === undefined) {
    console.error("usage: bun scripts/seed-staging.ts --db <file> [--files <dir>]");
    process.exit(1);
  }
  const db = openDb(dbPath);
  migrate(db);
  const store = diskStore({ dir: flag("--files") ?? process.env.FILES_DIR ?? "data/files", link: () => "" });
  const result = await seedStaging(db, store, new Date());
  db.close();
  console.log(`Seeded ${result.shows.length} events and ${result.members.filter((m) => m.id !== null).length} members.`);
  console.log(`TEST_PHONE_ALLOWLIST=${SEED_PHONES.join(",")}`);
  console.log(`FAKE_UNDELIVERABLE_PHONES=${UNDELIVERABLE_PHONE}`);
}
