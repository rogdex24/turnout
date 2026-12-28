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
 * The guide data gives every guide screen something to show: three hosts with a weekly series each, who have answered all, some and none of the newcomer questions, tagged
 * upcoming events across areas, one event without a host, a published weekly edition of picks with made-up lines, seven published places that do not exist, and for Chitra (the `ready` member) a past event she went to and can
 * review, a saved event and a followed host.
 *
 * The go-together states (handles, plans, groups, the live meet group) are on the tag `archive/go-together`. The members below
 * keep the numbers they had then.
 */
import type { Database } from "bun:sqlite";
import { deflateSync } from "node:zlib";
import { NOTICE_VERSION } from "@turnout/contract/app/notice";
import type { Gender, GroupPref } from "@turnout/contract/profile";
import {
  createPlace,
  importedPlace,
  markPlaceEdited,
  PLACE_PHOTO_PREFIX,
  savePlace,
  setPlacePhoto,
  setPlaceState,
} from "../src/catalog/cityPlace.js";
import { allEditions, createEdition, deleteEdition, saveEdition, setEditionState } from "../src/catalog/edition.js";
import { attachEvent, confirmFindUs, resolveOrganiserId, updateOrganiser } from "../src/catalog/organiser.js";
import { resolveVenueId } from "../src/catalog/venue.js";
import { placesFileSchema } from "../src/ingestion/placesImport.js";
import { putEvent } from "../src/ingestion/putEvent.js";
import { migrate } from "../src/migrate.js";
import { setEventSaved, setFollow } from "../src/social/activity.js";
import { getMemberByPhone, type MemberState, recordConsent } from "../src/social/members.js";
import { addReel } from "../src/social/reels.js";
import { diskStore, type ObjectStore } from "../src/utils/objectStore.js";
import { openDb } from "../src/utils/openDb.js";
import { istCalendarDate } from "../src/utils/time.js";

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
  status: MemberState;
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

/** A flat-colour picture, a different colour per member, so seeded photos are told apart. `dusk` darkens it toward the foot, so a cropped one still reads as a view. */
async function seedPhoto(
  index: number,
  { width, height, dusk }: { width: number; height: number; dusk: boolean } = { width: 64, height: 64, dusk: false },
): Promise<Uint8Array> {
  const colour = [(index * 53 + 40) % 256, (index * 97 + 90) % 256, (index * 29 + 150) % 256];
  const line = width * 3 + 1;
  const raw = Buffer.alloc(line * height);
  for (let y = 0; y < height; y++) {
    const shade = colour.map((part) => (dusk ? Math.round(part * (1 - (0.7 * y) / height)) : part));
    for (let x = 0; x < width; x++) raw.set(shade, y * line + 1 + x * 3);
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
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
  return shows.map((show) => {
    const startsAt = new Date(now.getTime() + show.hours * HOUR).toISOString();
    putEvent(db, {
      id: show.id,
      title: show.title,
      startsAt,
      venueId,
      venueName: "Seed Hall",
      category: show.category,
      priceMin: 799,
      url: "https://example.com/e",
      at,
    });
    return { id: show.id, title: show.title, startsAt };
  });
}

/**
 * Public promo reels from Hyderabad venues and performers, spread over the seeded shows, so the Reels tab has a feed to swipe. Only the
 * shortcode is stored; the video stays on Instagram and plays through its embed.
 */
export const SEED_REELS: readonly { eventId: string; shortcode: string }[] = [
  { eventId: SEED_SHOW_IDS.in2Days, shortcode: "DAAbb2hvF0e" },
  { eventId: SEED_SHOW_IDS.in2Days, shortcode: "C_ScmAcPM99" },
  { eventId: SEED_SHOW_IDS.in26Hours, shortcode: "DLW4KDoyUaS" },
  { eventId: SEED_SHOW_IDS.in2Hours, shortcode: "DHnx26Lt8QB" },
  { eventId: SEED_SHOW_IDS.in26Hours, shortcode: "DCle2G_Nwt7" },
  { eventId: SEED_SHOW_IDS.in2Hours, shortcode: "DDmY1TFzmSV" },
  { eventId: SEED_SHOW_IDS.in26Hours, shortcode: "DCBu1bjPoLG" },
];

/** The guide's events. The titles carry the words the tag rules read, so each gets tags as a synced event would. */
export const SEED_GUIDE_IDS = {
  gamesSoon: "seed-event-games-1",
  gamesLater: "seed-event-games-2",
  gamesPast: "seed-event-games-past",
  runSoon: "seed-event-run-1",
  runLater: "seed-event-run-2",
  pottery: "seed-event-pottery",
  quiz: "seed-event-quiz",
} as const;

export const SEED_ORGANISER_SLUGS = {
  games: "seed-board-room-club",
  run: "seed-lakeside-run-club",
  quiz: "seed-rooftop-quiz-club",
} as const;
export const SEED_SERIES_IDS = { games: "seed-series-games", run: "seed-series-run", quiz: "seed-series-quiz" } as const;

interface GuideVenue {
  name: string;
  area: string;
  latitude: number;
  longitude: number;
}

const GUIDE_VENUES = {
  madhapur: { name: "Seed Games Cafe", area: "madhapur", latitude: 17.4483, longitude: 78.3915 },
  gachibowli: { name: "Seed Lake Gate", area: "gachibowli", latitude: 17.4401, longitude: 78.3489 },
  kondapur: { name: "Seed Clay Studio", area: "kondapur", latitude: 17.46, longitude: 78.357 },
  jubilee: { name: "Seed Rooftop Cafe", area: "jubilee-hills", latitude: 17.4325, longitude: 78.4073 },
} as const satisfies Record<string, GuideVenue>;

const GUIDE_EVENTS: readonly {
  id: string;
  title: string;
  hours: number;
  venue: keyof typeof GUIDE_VENUES;
  category: string;
  priceMin: number | null;
  organiser: keyof typeof SEED_ORGANISER_SLUGS | null;
  /** The host's Instagram, for an event with no booking page. Left out, the event has a page. */
  url?: string;
  description?: string;
  /** How to find the host on this date, over the host's own line. */
  findUs?: string;
}[] = [
  {
    id: SEED_GUIDE_IDS.gamesSoon,
    title: "Board games for beginners, come alone",
    hours: 30,
    venue: "madhapur",
    category: "community",
    priceMin: 300,
    organiser: "games",
  },
  {
    id: SEED_GUIDE_IDS.gamesLater,
    title: "Board games for beginners, come alone",
    hours: 30 + 7 * 24,
    venue: "madhapur",
    category: "community",
    priceMin: 300,
    organiser: "games",
    findUs: "This week we are upstairs, at the round table.",
  },
  {
    id: SEED_GUIDE_IDS.gamesPast,
    title: "Board games night for newcomers",
    hours: -26,
    venue: "madhapur",
    category: "community",
    priceMin: 300,
    organiser: "games",
  },
  {
    id: SEED_GUIDE_IDS.runSoon,
    title: "Sunday run club, meet new people",
    hours: 54,
    venue: "gachibowli",
    category: "sports",
    priceMin: null,
    organiser: "run",
    url: "https://www.instagram.com/seed.lakesiderun/",
    description: "Five easy kilometres around the lake, then chai. Message us to join, or just show up at the gate.",
  },
  {
    id: SEED_GUIDE_IDS.runLater,
    title: "Sunday run club, meet new people",
    hours: 54 + 7 * 24,
    venue: "gachibowli",
    category: "sports",
    priceMin: null,
    organiser: "run",
  },
  {
    id: SEED_GUIDE_IDS.pottery,
    title: "Pottery for first-timers",
    hours: 76,
    venue: "kondapur",
    category: "workshop",
    priceMin: 1200,
    organiser: null,
  },
  {
    id: SEED_GUIDE_IDS.quiz,
    title: "Telugu quiz night on the rooftop",
    hours: 100,
    venue: "jubilee",
    category: "community",
    priceMin: 200,
    organiser: "quiz",
  },
];

const GUIDE_HOSTS = {
  games: {
    name: "Seed Board Room Club",
    series: { id: SEED_SERIES_IDS.games, title: "Saturday board games", ruleText: "Every Saturday, 6 pm" },
    fields: {
      instagram: "seed.boardroomclub",
      website: "https://example.com/board-room",
      newcomerNote: "Someone at the door pairs you with a table. Most people come on their own.",
      skillLevel: "beginner",
      whatToBring: "Nothing. Every game is taught at the table.",
      typicalSize: "small",
      languages: ["English", "Telugu"],
      food: "veg_available",
      alcohol: "none",
      takingPart: "watch_ok",
      findUs: { line: "The long table by the yellow lamp. Ask for board games.", at: "madhapur" },
    },
  },
  run: {
    name: "Seed Lakeside Run Club",
    series: { id: SEED_SERIES_IDS.run, title: "Sunday lakeside run", ruleText: "Every Sunday, 6 am" },
    fields: {
      instagram: "seed.lakesiderun",
      website: null,
      newcomerNote: "Pace groups from easy to quick, and a host runs at the back so nobody is left behind.",
      skillLevel: "none_needed",
      whatToBring: "Running shoes and water.",
      typicalSize: "medium",
      languages: ["English", "Hindi"],
      food: "none",
      takingPart: "everyone_joins",
    },
  },
  quiz: {
    name: "Seed Rooftop Quiz Club",
    series: { id: SEED_SERIES_IDS.quiz, title: "Rooftop quiz", ruleText: "Every other week" },
    fields: { languages: [] },
  },
} as const;

/**
 * The guide data. Hosts are found by name and their fields set again; series have fixed ids; Chitra's attendance, save and follow
 * are inserted once. Runs after the members, since her rows point at her member row.
 */
function seedGuide(db: Database, now: Date, chitra: string, jai: string): void {
  const at = now.toISOString();
  const venueIds = Object.fromEntries(
    Object.entries(GUIDE_VENUES).map(([key, venue]) => {
      const id = resolveVenueId(db, venue);
      if (id === null) throw new Error(`the seed venue ${venue.name} could not be placed`);
      return [key, id];
    }),
  ) as Record<keyof typeof GUIDE_VENUES, string>;
  const hosts = Object.fromEntries(
    Object.entries(GUIDE_HOSTS).map(([key, host]) => {
      // Invariant: the name gives a slug, so resolveOrganiserId always returns an id.
      const id = resolveOrganiserId(db, host.name, at) as string;
      const findUs = "findUs" in host.fields ? { line: host.fields.findUs.line, venueId: venueIds[host.fields.findUs.at] } : null;
      updateOrganiser(db, id, { ...host.fields, languages: [...host.fields.languages], findUs }, at);
      // A line an earlier run wrote may be too old to show.
      confirmFindUs(db, id, at);
      db.query(
        `INSERT INTO series (id, organiser_id, title, rule_text, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?5)
         ON CONFLICT(id) DO UPDATE SET title = excluded.title, rule_text = excluded.rule_text, state = 'active'`,
      ).run(host.series.id, id, host.series.title, host.series.ruleText, at);
      return [key, { id, seriesId: host.series.id }];
    }),
  ) as Record<keyof typeof GUIDE_HOSTS, { id: string; seriesId: string }>;

  for (const event of GUIDE_EVENTS) {
    const venue = GUIDE_VENUES[event.venue];
    putEvent(db, {
      id: event.id,
      title: event.title,
      startsAt: new Date(now.getTime() + event.hours * HOUR).toISOString(),
      venueId: venueIds[event.venue],
      venueName: venue.name,
      area: venue.area,
      category: event.category,
      priceMin: event.priceMin,
      isFree: event.priceMin === null,
      url: event.url ?? "https://example.com/e",
      description: event.description ?? null,
      at,
    });
    if (event.organiser !== null) {
      const host = hosts[event.organiser];
      attachEvent(db, event.id, { organiserId: host.id, seriesId: host.seriesId, newcomerNote: null, findUs: event.findUs ?? null }, at);
    }
  }

  db.query("INSERT OR IGNORE INTO attendance (id, event_id, member_id, method, at) VALUES (?, ?, ?, 'self_report', ?)").run(
    "01seedattendance0000000001",
    SEED_GUIDE_IDS.gamesPast,
    chitra,
    at,
  );
  // Jai went too and left a review, so the past event, its host and its series have a rating to show.
  db.query("INSERT OR IGNORE INTO attendance (id, event_id, member_id, method, at) VALUES (?, ?, ?, 'self_report', ?)").run(
    "01seedattendance0000000002",
    SEED_GUIDE_IDS.gamesPast,
    jai,
    at,
  );
  db.query(
    `INSERT OR IGNORE INTO review (id, event_id, member_id, attendance_id, rating, newcomer_friendly, was_welcomed, would_return, body,
                                   created_at, updated_at)
     VALUES ('01seedreview00000000000001', ?1, ?2, '01seedattendance0000000002', 5, 'yes', 1, 1, ?3, ?4, ?4)`,
  ).run(SEED_GUIDE_IDS.gamesPast, jai, "I came alone and was at a table within five minutes.", at);
  setEventSaved(db, chitra, SEED_GUIDE_IDS.runSoon, true, now);
  setFollow(db, chitra, "organiser", hosts.games.id, true, now);
}

export const SEED_EDITION_SLUG = "seed-picks";

/** A weekly edition over the seeded events, made again on each run because its days move with them. Every line is made up. */
function seedEdition(db: Database, now: Date): void {
  const at = now.toISOString();
  // In any state: someone may have unpublished it to try that.
  const old = allEditions(db).find((edition) => edition.slug === SEED_EDITION_SLUG);
  if (old) deleteEdition(db, old.id);
  const days = { firstDay: istCalendarDate(now), lastDay: istCalendarDate(new Date(now.getTime() + 76 * HOUR)) };
  // Invariant: a given slug is always enough for an id.
  const id = createEdition(db, { slug: SEED_EDITION_SLUG, kind: "weekly", title: null, ...days }, at) as string;
  saveEdition(
    db,
    id,
    {
      title: null,
      intro: "A made-up edition over the seeded events, so the picks have something to show.",
      ...days,
      items: [
        { eventId: SEED_GUIDE_IDS.gamesSoon, line: "Made-up line: the host puts newcomers at a table, so you need no group." },
        { eventId: SEED_SHOW_IDS.in26Hours, line: "Made-up line: a standing room, so nobody sits alone at a table for four." },
        { eventId: SEED_SHOW_IDS.in2Days, line: "Made-up line: rows of seats and one show, over before the last train." },
        { eventId: SEED_GUIDE_IDS.runSoon, line: "Made-up line: free, and the pace is slow enough to talk." },
        { eventId: SEED_GUIDE_IDS.pottery, line: "Made-up line: your hands are busy, so talking is optional." },
      ],
    },
    at,
  );
  setEditionState(db, id, "published", at);
}

/** The made-up places of the import's own fixture, published, each with a drawn picture in the store. */
export async function seedPlaces(db: Database, store: ObjectStore, now: Date): Promise<void> {
  const at = now.toISOString();
  const items = placesFileSchema.parse(await Bun.file(new URL("../test/fixtures/places.json", import.meta.url)).json());
  for (const [index, item] of items.entries()) {
    const facts = { ...item, pointSource: item.point_source, headsUp: item.heads_up, officialUrl: item.official_url };
    // Invariant: every fixture name has Latin letters, so it gives an address.
    const id = importedPlace(db, item.name, item.qid)?.id ?? (createPlace(db, facts, item.qid, at) as string);
    savePlace(db, id, facts, at);
    const size = { width: 480, height: 320 };
    const key = `${PLACE_PHOTO_PREFIX}seed-${index + 1}.jpg`;
    await store.put(key, await seedPhoto(index + 3, { ...size, dusk: true }), "image/jpeg");
    const { author, licence, licence_url: licenceUrl, file_page: sourceUrl } = item.photo;
    setPlacePhoto(db, id, { key, ...size, author, licence, licenceUrl, sourceUrl }, at);
    markPlaceEdited(db, id, istCalendarDate(now), at);
    setPlaceState(db, id, "published", at);
  }
}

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
      `INSERT INTO member (id, state, state_reason, created_at) VALUES (?1, ?2, ?3, ?4)
       ON CONFLICT(id) DO UPDATE SET state = excluded.state, state_reason = excluded.state_reason, deleted_at = NULL`,
    ).run(id, entry.status, entry.statusReason ?? null, at);
    db.query(
      `INSERT INTO member_private (member_id, phone, first_name, gender, group_kind_pref, photo_key) VALUES (?1, ?2, ?3, ?4, ?5, ?6)
       ON CONFLICT(member_id) DO UPDATE SET first_name = excluded.first_name, gender = excluded.gender,
         group_kind_pref = excluded.group_kind_pref, photo_key = excluded.photo_key`,
    ).run(id, phone, entry.firstName, entry.gender, entry.groupPref, photoKey);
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
    addReel(db, reel.eventId, reel.shortcode, new Date(now.getTime() + index));
  const members: SeededMember[] = [];
  for (const [index, entry] of SEED_MEMBERS.entries()) members.push(await upsertMember(db, store, entry, index, now));
  // Invariant: these members always have a row (only `undeliverable` has none).
  const idOf = (state: SeedState) => members.find((member) => member.state === state)?.id as string;
  seedGuide(db, now, idOf("ready"), idOf("stopped"));
  seedEdition(db, now);
  await seedPlaces(db, store, now);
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
  console.log(
    `Seeded ${result.shows.length + Object.keys(SEED_GUIDE_IDS).length} events and ${result.members.filter((m) => m.id !== null).length} members.`,
  );
  console.log(`TEST_PHONE_ALLOWLIST=${SEED_PHONES.join(",")}`);
  console.log(`FAKE_UNDELIVERABLE_PHONES=${UNDELIVERABLE_PHONE}`);
}
