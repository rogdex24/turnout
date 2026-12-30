import type { Category } from "../../catalog/category.js";
import type { Occurrence } from "../../catalog/types.js";
import { inHyderabad } from "../../catalog/venue.js";
import { type FetchLike, USER_AGENT } from "../../utils/http.js";
import { DAY_MS, IST_OFFSET_MS } from "../../utils/time.js";
import {
  asRecord,
  cleanTitle,
  httpsCover,
  isAdvertisement,
  isIstMidnight,
  isSourceUrl,
  MAX_DAYS_FROM_NOW,
  readHostName,
  readNumber,
} from "./shared.js";

// AllEvents.in Hyderabad city listing: HTML page with embedded JSON-LD (title,
// url, venue, geo) and a parallel event-card list (date text, price text) that
// JSON-LD doesn't carry. We correlate the two by the numeric event id, which
// appears both in the JSON-LD url and as the card's `data-eid` attribute. The
// host, the end time and the labels come from a third list, `_this.events_data`
// in the page's own script: JSON-LD names an organizer on only a few events and
// gives an end's day without its time.

export const SOURCE_NAME = "allevents";
const BASE_URL = "https://allevents.in/hyderabad/all";
export const RATE_LIMIT_MS = 1100; // just over 1 req/sec, per SPEC.md 9.3
const MAX_PAGES = 20;
const MAX_VENUES_PER_TITLE = 12; // data-model.md 6.1 junk filter

/**
 * AllEvents accounts that list other people's events, as seen on 2026-12-23. The name says where AllEvents found the event and not
 * who runs it, so an event of theirs has no host. By account number (`org_id`), since a real host may also be called "Momentum".
 */
const LISTING_ACCOUNTS = new Set([
  "24815726", // Event Navigator: 231,300 events in every city, with BookMyShow's venue wording. 226 of our 389 that day.
  "26919017", // Momentum: 14,100 events in every city, copied from District and linking to it.
  "27456988", // RunnersDuniya.com: a calendar of running events across India.
  "2600613", // Trade Fairs: the trade fair list of tradeindia.com.
]);

// data-model.md 6.1: reject known spam patterns before storage.
const SPAM_TITLE_PATTERNS: RegExp[] = [
  /\bastrology\b/i,
  /\bmake money\b/i,
  /\bdistance mba\b/i,
  /\bwebinar\b(?=.*\bcertificate\b)/i,
  // One or two Latin letters or digits, or none of any script: somebody trying the form. A Telugu or Tamil title never matches.
  // Read without the phone number, or a title that is only a number would pass.
  /^[^\p{L}\p{N}]*[a-z0-9]{0,2}[^\p{L}\p{N}]*$/iu,
];

/**
 * What a label says about an event's kind. Measured on the test page: for the 17 labelled events there whose title says nothing, the first
 * of these is right. The rest say nothing: "art", "workshops", "performances" and "fitness" stand on stand-up and jewellery fairs alike.
 */
const LABEL_KINDS = new Map<string, Category>([
  ["comedy", "comedy"],
  ["concerts", "music"],
  ["music", "music"],
  ["live-music", "music"],
  ["edm", "music"],
  ["parties", "nightlife"],
  ["running", "sports"],
  ["sports", "sports"],
  ["magic-show", "theatre"],
  ["exhibitions", "community"],
  ["conferences", "community"],
  ["festivals", "community"],
  ["meetups", "community"],
]);

/** Hyderabad in Pakistan. AllEvents puts its posts on our page, with an address and a point it made up in our city. */
const PAKISTAN = /,\s*(sindh|pakistan)\s*$/i;
const OTHER_STATE =
  /(?:^|,)\s*(?:andhra pradesh|assam|bihar|chhattisgarh|delhi|goa|gujarat|haryana|himachal pradesh|jharkhand|karnataka|kerala|madhya pradesh|maharashtra|odisha|puducherry|punjab|rajasthan|tamil ?nadu|uttar pradesh|uttarakhand|west bengal)[\s,]*(?:\d{6})?[\s,]*(?:india)?\s*$/i;
/** Addresses here from before 2014 still say Andhra Pradesh, with a PIN code of ours. */
const TELANGANA_PIN = /(?<!\d)50\d{4}(?!\d)/;
/** Towns seen as a venue's whole name with a wrong address near us. Only for those: an address with a state or a PIN speaks for itself. */
const OTHER_TOWN = /^tiruvannamalai$/i;

/**
 * Whether the listing's own words put it in another state or country. AllEvents says "Hyderabad, TS" in the city and state of every
 * event on the page, and gives a place it cannot find the nearest address it knows, so only the venue's name and the street line count.
 * A place in Telangana (its PIN codes start with 50) stays even outside the box, as does one that says nothing.
 */
function isElsewhere(raw: AllEventsRawEvent): boolean {
  const venue = raw.venueName?.trim() ?? "";
  if (PAKISTAN.test(venue)) return true;
  if (raw.latitude !== null && raw.longitude !== null && inHyderabad(raw.latitude, raw.longitude)) return false;
  if (OTHER_TOWN.test(venue)) return true;
  const address = raw.address ?? "";
  if (/\b(hyderabad|telangana)\b/i.test(`${venue} ${address}`)) return false;
  return (
    [venue, address].some((text) => OTHER_STATE.test(text) && !TELANGANA_PIN.test(text)) || /(?<!\d)(?!50)[1-8]\d{5}(?!\d)/.test(address)
  );
}

const MONTHS: Record<string, number> = {
  jan: 0,
  feb: 1,
  mar: 2,
  apr: 3,
  may: 4,
  jun: 5,
  jul: 6,
  aug: 7,
  sep: 8,
  oct: 9,
  nov: 10,
  dec: 11,
};

// Matches "Sat, 19 Sep • 06:00 PM" and "Fri, 02 Oct, 2026 - 06:30 PM"
// (year and separator both vary; a trailing "+ 2 more" is ignored).
const DATE_TEXT_PATTERN = /(\d{1,2})\s+([A-Za-z]{3})(?:,?\s*(\d{4}))?\s*[•-]\s*(\d{1,2}):(\d{2})\s*(AM|PM)/i;

export interface AllEventsRawEvent {
  id: string;
  title: string;
  sourceUrl: string;
  venueName: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  /** The poster. Null when the page has none. */
  imageUrl: string | null;
  /** Raw scraped text, e.g. "Sat, 19 Sep • 06:00 PM"; null when the card had none. */
  startsAtText: string | null;
  /** Raw scraped text: "Free", "INR 499", "INR 1.0k", or null when unknown. */
  priceText: string | null;
  /** Who runs it; null when the page does not say or the account only lists other people's events. */
  organiserName: string | null;
  /** The clock in India written as if it were UTC, in seconds: 6 PM here reads as 6 PM UTC. Null when the page does not say. */
  localStart: number | null;
  localEnd: number | null;
  /** AllEvents' own labels, the closest first. Noisy: they never make a tag. */
  labels: string[];
}

interface JsonLdEvent {
  "@type"?: string;
  name?: string;
  url?: string;
  image?: unknown;
  location?: {
    name?: string;
    address?: { streetAddress?: string };
    geo?: { latitude?: string; longitude?: string };
  };
}

function extractJsonLdEvents(html: string): JsonLdEvent[] {
  for (const match of html.matchAll(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/g)) {
    try {
      const parsed = JSON.parse(match[1]!) as unknown; // group 1 is mandatory in the pattern
      if (Array.isArray(parsed) && parsed.length > 0 && parsed[0]?.["@type"] === "Event") {
        return parsed as JsonLdEvent[];
      }
    } catch {
      // not JSON, or not the events block; keep scanning other script tags
    }
  }
  return [];
}

type ListFacts = Pick<AllEventsRawEvent, "organiserName" | "localStart" | "localEnd" | "labels">;

const NO_FACTS: ListFacts = { organiserName: null, localStart: null, localEnd: null, labels: [] };

/** What the page's own list says, by event id. Empty when there is no such list or it cannot be read: a missing fact never costs the event. */
function extractFacts(html: string): Map<string, ListFacts> {
  const facts = new Map<string, ListFacts>();
  const list = html.match(/_this\.events_data = (\[\{.*\}\]);/)?.[1];
  if (!list) return facts;
  try {
    for (const item of JSON.parse(list) as unknown[]) {
      const event = asRecord(item);
      const organizer = asRecord(event?.organizer);
      const labels = asRecord(event?.custom_params)?.merged_lookup;
      facts.set(String(event?.event_id), {
        organiserName: LISTING_ACCOUNTS.has(String(organizer?.org_id)) ? null : readHostName(organizer?.name),
        localStart: readNumber(event?.start_time),
        localEnd: readNumber(event?.end_time),
        labels: Array.isArray(labels) ? labels.filter((label) => typeof label === "string") : [],
      });
    }
  } catch {
    // not JSON any more
  }
  return facts;
}

/**
 * The poster's own address. The page links to a resized AVIF copy whose last part is that address in base64. WhatsApp shows no AVIF in
 * the preview of a link, so we take the JPEG it was made from, and the copy only when that cannot be read.
 */
function posterOf(image: unknown): string | null {
  const copy = httpsCover(image);
  if (!copy) return null;
  const encoded = copy.match(/\/([\w-]+)\.avif$/)?.[1] ?? "";
  const original = httpsCover(Buffer.from(encoded, "base64url").toString());
  return original && /^https:\/\/[\w-]+\.allevents\.in\/[^\s"'<>]+$/.test(original) ? original : copy;
}

function idFromUrl(url: string | undefined): string | null {
  const match = url?.match(/\/(\d+)\/?$/);
  return match ? match[1]! : null; // group 1 is mandatory in the pattern
}

/** The event's card in the list. A featured event is also in the banner above it, with the same id and no date. */
function findCardBlock(html: string, id: string): string | null {
  const start = html.search(new RegExp(`<li\\b[^>]*\\bdata-eid="${id}"`));
  if (start === -1) return null;
  const end = html.indexOf("</li>", start);
  return end === -1 ? html.slice(start) : html.slice(start, end);
}

function extractDateText(cardBlock: string): string | null {
  const match = cardBlock.match(/class="date"[^>]*>\s*([^<]+?)\s*<\/div>/);
  return match ? match[1]!.replace(/\s+/g, " ").trim() : null;
}

function extractPriceText(cardBlock: string): string | null {
  const start = cardBlock.indexOf('class="meta-bottom"');
  const scope = start === -1 ? cardBlock : cardBlock.slice(start);
  const text = scope.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
  if (/\bFree\b/i.test(text)) return "Free";
  const priced = text.match(/INR\s*[\d.]+k?/i);
  return priced ? priced[0].trim() : null;
}

/** Parses one listing page's HTML into raw event records. Pure function, no I/O. */
export function parseListingPage(html: string): AllEventsRawEvent[] {
  const events: AllEventsRawEvent[] = [];
  const facts = extractFacts(html);

  for (const raw of extractJsonLdEvents(html)) {
    const id = idFromUrl(raw.url);
    if (!id || !raw.name || !raw.url) continue;
    const cardBlock = findCardBlock(html, id);
    const latitude = Number(raw.location?.geo?.latitude);
    const longitude = Number(raw.location?.geo?.longitude);

    events.push({
      id,
      title: raw.name,
      sourceUrl: raw.url,
      venueName: raw.location?.name ?? null,
      address: raw.location?.address?.streetAddress ?? null,
      latitude: Number.isFinite(latitude) ? latitude : null,
      longitude: Number.isFinite(longitude) ? longitude : null,
      startsAtText: cardBlock ? extractDateText(cardBlock) : null,
      imageUrl: posterOf(raw.image),
      priceText: cardBlock ? extractPriceText(cardBlock) : null,
      ...(facts.get(id) ?? NO_FACTS),
    });
  }

  return events;
}

/** Wall-clock text is Asia/Kolkata, matching every other Indian Tier A source. */
export function parseStartsAt(dateText: string, now: Date = new Date()): string | null {
  const match = dateText.match(DATE_TEXT_PATTERN);
  if (!match) return null;
  // The month, hour, minute and AM/PM groups are mandatory in DATE_TEXT_PATTERN.
  const [, dayStr, monthStr, yearStr, hourStr, minuteStr, ampm] = match;
  const month = MONTHS[monthStr!.toLowerCase()];
  if (month === undefined) return null;

  let hour = Number(hourStr) % 12;
  if (ampm!.toUpperCase() === "PM") hour += 12;
  const day = Number(dayStr);
  const minute = Number(minuteStr);

  const build = (year: number): Date =>
    new Date(
      `${year}-${String(month + 1).padStart(2, "0")}-${String(day).padStart(2, "0")}` +
        `T${String(hour).padStart(2, "0")}:${String(minute).padStart(2, "0")}:00+05:30`,
    );

  if (yearStr) {
    const withYear = build(Number(yearStr));
    return Number.isNaN(withYear.getTime()) ? null : withYear.toISOString();
  }

  // No year on the card: assume the current IST year, rolling to next year
  // for dates that would otherwise land in the past (e.g. scraped in late
  // December for an early-January event).
  const currentYear = Number(new Intl.DateTimeFormat("en-US", { timeZone: "Asia/Kolkata", year: "numeric" }).format(now));
  const candidate = build(currentYear);
  if (Number.isNaN(candidate.getTime())) return null;
  const oneDayMs = 24 * 60 * 60 * 1000;
  return candidate.getTime() < now.getTime() - oneDayMs ? build(currentYear + 1).toISOString() : candidate.toISOString();
}

export function parsePrice(priceText: string | null): { priceMin: number | null; isFree: boolean } {
  if (!priceText) return { priceMin: null, isFree: false }; // "unknown" is distinct from "free"
  if (/free/i.test(priceText)) return { priceMin: 0, isFree: true };
  const match = priceText.match(/INR\s*([\d.]+)(k)?/i);
  if (!match) return { priceMin: null, isFree: false };
  const value = Number(match[1]) * (match[2] ? 1000 : 1);
  return { priceMin: Number.isFinite(value) ? value : null, isFree: false };
}

const HOUR_MS = 3_600_000;
/** A party until the morning is shorter than this. A second morning of the same workshop starts later than this. */
const MAX_OCCASION = 18 * HOUR_MS;
/** The fairs and fests of several days on the test page open between 10 AM and noon, its stand-up from 3 PM on. */
const FAIR_OPENS_BY = 12 * HOUR_MS;
const MAX_FAIR = 7 * DAY_MS;

/**
 * When the event ends, or null when the page does not say it in a way we can stand behind. A wrong end is worse than none: it tells
 * people whether they can still catch the last metro.
 */
function readEndsAt(raw: AllEventsRawEvent, startsAt: string): string | null {
  if (raw.localStart === null || raw.localEnd === null) return null;
  const start = raw.localStart * 1000;
  const end = raw.localEnd * 1000;
  // The list and the card must mean the same start, or the end is another occasion's.
  if (start - IST_OFFSET_MS !== Date.parse(startsAt)) return null;
  // Several dates: the end is the last date's start ("+ 2 more").
  if (/\+\s*\d+ more/i.test(raw.startsAtText ?? "")) return null;
  // One hour is what stands there when nobody gave an end: a marathon from 5 to 6 AM, a conference from 7 to 8 AM.
  if (end - start <= HOUR_MS) return null;
  const clock = (at: number) => at % DAY_MS;
  // 11:59 PM says which day and not what time: a food fest of three days ends its first one so.
  if (clock(end) >= DAY_MS - 60_000) return null;

  const nextNoon = start - clock(start) + 1.5 * DAY_MS;
  const isOneOccasion = end < nextNoon && end - start < MAX_OCCASION;
  // Later than that it is the closing time of a fair, which opens by noon and closes later than it opens. Else it is the last of several shows.
  const isFair = clock(start) <= FAIR_OPENS_BY && clock(end) > clock(start) && end - start < MAX_FAIR;
  return isOneOccasion || isFair ? new Date(end - IST_OFFSET_MS).toISOString() : null;
}

/** The first label that names a kind. */
function kindOfLabels(labels: string[]): Category | null {
  for (const label of labels) {
    const kind = LABEL_KINDS.get(label);
    if (kind) return kind;
  }
  return null;
}

function isSpamTitle(title: string): boolean {
  return isAdvertisement(title) || SPAM_TITLE_PATTERNS.some((pattern) => pattern.test(cleanTitle(title)));
}

/**
 * data-model.md 6.1's "same title at more than 12 venues" rule needs the
 * whole batch, not one record, so it runs as a separate pass over the
 * fetched page(s) rather than inside toOccurrence.
 */
export function dropVenueFloodedTitles(events: AllEventsRawEvent[]): AllEventsRawEvent[] {
  const venuesByTitle = new Map<string, Set<string>>();
  for (const event of events) {
    const key = event.title.trim().toLowerCase();
    const venues = venuesByTitle.get(key) ?? new Set<string>();
    if (event.venueName) venues.add(event.venueName);
    venuesByTitle.set(key, venues);
  }
  return events.filter((event) => (venuesByTitle.get(event.title.trim().toLowerCase())?.size ?? 0) <= MAX_VENUES_PER_TITLE);
}

/** Applies the section 6.1 junk filter and normalises a survivor into an Occurrence. Returns null to hold. */
export function toOccurrence(raw: AllEventsRawEvent, now: Date = new Date()): Occurrence | null {
  if (!isSourceUrl(raw.sourceUrl)) return null;
  if (!raw.venueName && !raw.address) return null; // online-only, no Hyderabad venue
  if (isSpamTitle(raw.title) || isElsewhere(raw)) return null;

  const startsAt = raw.startsAtText ? parseStartsAt(raw.startsAtText, now) : null;
  if (!startsAt) return null;
  const daysFromNow = (new Date(startsAt).getTime() - now.getTime()) / (24 * 60 * 60 * 1000);
  if (Math.abs(daysFromNow) > MAX_DAYS_FROM_NOW) return null;

  const { priceMin, isFree } = parsePrice(raw.priceText);

  return {
    sourceEventId: raw.id,
    sourceSlotId: "default",
    slug: null,
    title: cleanTitle(raw.title),
    description: null,
    // A real midnight party loses its time too. They are rare, and "12:00 AM" was wrong for all the others.
    ...(isIstMidnight(startsAt) ? { timeKind: "date-only", endsAt: null } : { timeKind: "timed", endsAt: readEndsAt(raw, startsAt) }),
    startsAt,
    venueName: raw.venueName,
    address: raw.address,
    latitude: raw.latitude,
    longitude: raw.longitude,
    categories: [],
    tags: [],
    fallbackKind: kindOfLabels(raw.labels),
    priceMin,
    isFree,
    sourceUrl: raw.sourceUrl,
    imageUrl: raw.imageUrl,
    organiser: raw.organiserName,
  };
}

export interface FetchAllEventsOptions {
  fetchImpl?: FetchLike;
  sleepMs?: number;
}

async function fetchPage(page: number, fetchImpl: FetchLike): Promise<string> {
  const url = page <= 1 ? BASE_URL : `${BASE_URL}?page=${page}`;
  const response = await fetchImpl(url, { headers: { "user-agent": USER_AGENT } });
  if (!response.ok) {
    throw new Error(`AllEvents page ${page} failed: ${response.status} ${response.statusText}`);
  }
  return response.text();
}

/** Pages until a page repeats only already-seen ids, which is how this site signals "past the end". */
export async function fetchAllEvents(options: FetchAllEventsOptions = {}): Promise<AllEventsRawEvent[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepMs = options.sleepMs ?? RATE_LIMIT_MS;
  const seen = new Set<string>();
  const all: AllEventsRawEvent[] = [];

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const html = await fetchPage(page, fetchImpl);
    const events = parseListingPage(html);
    if (events.length === 0) break;

    let newOnPage = 0;
    for (const event of events) {
      if (!seen.has(event.id)) {
        seen.add(event.id);
        all.push(event);
        newOnPage += 1;
      }
    }
    if (newOnPage === 0) break;
    if (page < MAX_PAGES && sleepMs > 0) await Bun.sleep(sleepMs);
  }

  return dropVenueFloodedTitles(all);
}
