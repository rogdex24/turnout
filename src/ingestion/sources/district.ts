import { keepTickets, type TicketPrice, ticketPrices } from "@turnout/contract/price";
import type { Occurrence } from "../../catalog/types.js";
import { type FetchLike, USER_AGENT } from "../../utils/http.js";
import type { Json } from "./shared.js";
import {
  asRecord,
  cleanTitle,
  httpsCover,
  isIstMidnight,
  isSourceUrl,
  MAX_DAYS_FROM_NOW,
  MAX_DESCRIPTION_LENGTH,
  readHostName,
  readNumber,
  readString,
} from "./shared.js";

/** District (Zomato) Hyderabad events via public city listing JSON-LD + event-detail pages. */
export const SOURCE_NAME = "district";
export const RATE_LIMIT_MS = 1100;

export const LISTING_URLS = [
  "https://www.district.in/events/upcoming-events-in-hyderabad",
  "https://www.district.in/events/events-this-weekend-in-hyderabad",
];
export const SITEMAP_URL = "https://cdn.district.in/sitemap/event-detail-pages.xml";
const MAX_DETAIL_FETCHES = 250;
/** More event pages without a date than this, and more than one in ten, is a page we can no longer read, not events still being planned. */
const MAX_UNDATED = 5;
/** This many listed events' own pages that fail one after another is a site that is down or keeps us waiting, so the rest are not asked. */
const MAX_FAILURES_IN_A_ROW = 3;
const MAX_TICKETS = 12;
const MAX_TICKET_NAME = 120;

export interface DistrictRawEvent {
  id: string;
  title: string;
  sourceUrl: string;
  description: string | null;
  startsAt: string | null;
  endsAt: string | null;
  venueName: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  priceMin: number | null;
  /** Read only from an event's own page. Null when that page was not read. */
  tickets: TicketPrice[] | null;
  imageUrl: string | null;
  /** Read only from an event's own page (`shownHostName`). */
  organiserName: string | null;
}

function extractJsonLdBlocks(html: string): Json[] {
  const blocks: Json[] = [];
  for (const match of html.matchAll(/<script[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script>/gi)) {
    try {
      const parsed = JSON.parse(match[1]!) as unknown; // group 1 is mandatory in the pattern
      if (parsed && typeof parsed === "object") blocks.push(parsed as Json);
    } catch {
      // skip malformed blocks
    }
  }
  return blocks;
}

/** A listing's URL is text from a page, so it is fetched only when it leads to District itself. */
function isDistrictUrl(url: string): boolean {
  return isSourceUrl(url) && new URL(url).origin === "https://www.district.in";
}

function slugFromUrl(url: string): string | null {
  const match = url.match(/\/events\/([a-z0-9-]+)\/?/i);
  return match ? match[1]! : null; // group 1 is mandatory in the pattern
}

function firstImage(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    for (const item of value) {
      const image = firstImage(item);
      if (image) return image;
    }
  }
  return null;
}

function locationFields(location: unknown): {
  venueName: string | null;
  address: string | null;
  locality: string | null;
  latitude: number | null;
  longitude: number | null;
} {
  const loc = asRecord(location);
  if (!loc) return { venueName: null, address: null, locality: null, latitude: null, longitude: null };
  const address = asRecord(loc.address);
  const geo = asRecord(loc.geo);
  const street = readString(address?.streetAddress);
  const locality = readString(address?.addressLocality);
  const venueName = readString(loc.name);
  const composed = [street, locality].filter(Boolean).join(", ") || null;
  return {
    venueName,
    address: composed,
    locality,
    latitude: readNumber(geo?.latitude),
    longitude: readNumber(geo?.longitude),
  };
}

function offerPriceMin(offers: unknown): number | null {
  const offer = asRecord(offers);
  if (!offer) return null;
  const low = readNumber(offer.lowPrice);
  if (low !== null) return low;
  return readNumber(offer.price);
}

/**
 * The tickets on an event's own page, as printed. A sold-out one is kept with that fact: it can be the only one that says what
 * others pay. One with no name or no real price is left out.
 */
function readTickets(offers: unknown): TicketPrice[] {
  const list = asRecord(offers)?.offers;
  if (!Array.isArray(list)) return [];
  const tickets = list.flatMap((entry) => {
    const offer = asRecord(entry);
    const name = [...cleanTitle(readString(offer?.name) ?? "")].slice(0, MAX_TICKET_NAME).join("").trim();
    const price = readNumber(offer?.price);
    return name && price !== null && price >= 0
      ? [{ name, price, sold_out: /\/SoldOut$/i.test(readString(offer?.availability) ?? "") }]
      : [];
  });
  return keepTickets(tickets, MAX_TICKETS);
}

function eventFromJsonLd(event: Json): DistrictRawEvent | null {
  if (event["@type"] !== "Event") return null;
  const sourceUrl = readString(event.url);
  if (!sourceUrl) return null;
  const id = slugFromUrl(sourceUrl);
  const title = readString(event.name);
  if (!id || !title) return null;
  const loc = locationFields(event.location);
  const description = readString(event.description);
  return {
    id,
    title,
    sourceUrl,
    description: description ? description.slice(0, MAX_DESCRIPTION_LENGTH) : null,
    startsAt: readString(event.startDate),
    endsAt: readString(event.endDate),
    venueName: loc.venueName,
    address: loc.address,
    latitude: loc.latitude,
    longitude: loc.longitude,
    priceMin: offerPriceMin(event.offers),
    tickets: null,
    imageUrl: firstImage(event.image),
    organiserName: null,
  };
}

/** True when the listing is clearly a Hyderabad event (city pages sometimes include touring leftovers). */
export function isHyderabadEvent(raw: DistrictRawEvent): boolean {
  const haystack = `${raw.sourceUrl} ${raw.venueName ?? ""} ${raw.address ?? ""}`.toLowerCase();
  if (haystack.includes("hyderabad")) return true;
  // Nanakramguda / Gachibowli etc. without the city name still count when on a Hyd city page URL.
  return false;
}

export function parseListingPage(html: string): DistrictRawEvent[] {
  const out: DistrictRawEvent[] = [];
  for (const block of extractJsonLdBlocks(html)) {
    if (block["@type"] !== "ItemList" || !Array.isArray(block.itemListElement)) continue;
    for (const entry of block.itemListElement) {
      const listItem = asRecord(entry);
      const event = asRecord(listItem?.item) ?? listItem;
      if (!event) continue;
      const parsed = eventFromJsonLd(event);
      if (parsed) out.push(parsed);
    }
  }
  return out;
}

/**
 * The host's name as District shows it, or none. The JSON-LD holds the account's legal name, which can be a private person's, so it
 * is never stored. The data the page is drawn from has both in the event's `brand_id`, so the shown name is taken only from beside
 * that same legal name.
 */
function shownHostName(html: string, legalName: string | null): string | null {
  try {
    const chunks = html.matchAll(/self\.__next_f\.push\(\[1,("(?:[^"\\]|\\.)*")\]\)/g);
    const data = [...chunks].map((chunk) => JSON.parse(chunk[1]!) as string).join(""); // group 1 is mandatory in the pattern
    const brand = asRecord(JSON.parse(/"brand_id":(\{(?:[^{}]|\{[^{}]*\})*\})/.exec(data)?.[1] ?? "null"));
    return legalName !== null && readHostName(brand?.name) === legalName ? readHostName(brand?.display_name) : null;
  } catch {
    return null;
  }
}

export function parseEventDetailPage(html: string): DistrictRawEvent | null {
  for (const block of extractJsonLdBlocks(html)) {
    const parsed = eventFromJsonLd(block);
    if (parsed) {
      const organiserName = shownHostName(html, readHostName(asRecord(block.organizer)?.name));
      return { ...parsed, tickets: readTickets(block.offers), organiserName };
    }
  }
  return null;
}

export function parseSitemapEventUrls(xml: string): string[] {
  const urls: string[] = [];
  for (const match of xml.matchAll(/<loc>\s*(https:\/\/www\.district\.in\/events\/[^<\s]+)\s*<\/loc>/gi)) {
    urls.push(match[1]!.trim()); // group 1 is mandatory in the pattern
  }
  return urls;
}

export function hyderabadSitemapUrls(urls: string[]): string[] {
  return urls.filter((url) => /hyderabad/i.test(url));
}

export function toOccurrence(raw: DistrictRawEvent, now: Date = new Date()): Occurrence | null {
  if (!isSourceUrl(raw.sourceUrl)) return null;
  if (!isHyderabadEvent(raw)) return null;
  if (!raw.startsAt) return null;
  const startsAtMs = Date.parse(raw.startsAt);
  if (Number.isNaN(startsAtMs)) return null;
  const daysFromNow = (startsAtMs - now.getTime()) / (24 * 60 * 60 * 1000);
  if (daysFromNow < -1 || daysFromNow > MAX_DAYS_FROM_NOW) return null;

  const startsAt = new Date(startsAtMs).toISOString();
  const endsAt = raw.endsAt && !Number.isNaN(Date.parse(raw.endsAt)) ? new Date(raw.endsAt).toISOString() : null;
  const priceMin = raw.priceMin;
  const isFree = ticketPrices(raw.tickets ?? [])?.isFree ?? (priceMin !== null && priceMin <= 0);
  return {
    sourceEventId: raw.id,
    sourceSlotId: raw.startsAt.slice(0, 10),
    slug: raw.id,
    title: cleanTitle(raw.title),
    description: raw.description,
    startsAt,
    // A day pass open "09 am to 04 pm" is printed as midnight with no end.
    ...(endsAt === null && isIstMidnight(startsAt) ? { timeKind: "date-only", endsAt } : { timeKind: "timed", endsAt }),
    venueName: raw.venueName,
    address: raw.address,
    latitude: raw.latitude,
    longitude: raw.longitude,
    categories: [],
    tags: [],
    priceMin,
    isFree,
    tickets: raw.tickets,
    sourceUrl: raw.sourceUrl,
    imageUrl: httpsCover(raw.imageUrl),
    organiser: raw.organiserName,
  };
}

async function fetchText(url: string, fetchImpl: FetchLike): Promise<string> {
  const response = await fetchImpl(url, {
    headers: { "user-agent": USER_AGENT, accept: "text/html,application/xhtml+xml,application/xml" },
  });
  if (!response.ok) throw new Error(`District fetch failed ${response.status} ${response.statusText} for ${url}`);
  return response.text();
}

export interface FetchAllOptions {
  fetchImpl?: FetchLike;
  sleepMs?: number;
  /** When false, skip sitemap detail crawls (listing JSON-LD only). Default true. */
  fetchDetails?: boolean;
  maxDetailFetches?: number;
}

/**
 * Prefer city listing ItemList JSON-LD (fast, structured). Optionally enrich /
 * extend coverage by crawling Hyderabad URLs from the public event sitemap and
 * parsing each detail page's Event JSON-LD.
 */
export async function fetchAllEvents(options: FetchAllOptions = {}): Promise<DistrictRawEvent[]> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const sleepMs = options.sleepMs ?? RATE_LIMIT_MS;
  const fetchDetails = options.fetchDetails ?? process.env.DISTRICT_FETCH_DETAILS !== "0";
  const maxDetailFetches =
    options.maxDetailFetches ??
    (process.env.DISTRICT_MAX_DETAIL_FETCHES ? Number(process.env.DISTRICT_MAX_DETAIL_FETCHES) : MAX_DETAIL_FETCHES);

  const byId = new Map<string, DistrictRawEvent>();

  for (let i = 0; i < LISTING_URLS.length; i += 1) {
    const html = await fetchText(LISTING_URLS[i]!, fetchImpl);
    for (const event of parseListingPage(html)) {
      const previous = byId.get(event.id);
      byId.set(event.id, previous ? mergeRaw(previous, event) : event);
    }
    if (sleepMs > 0 && i < LISTING_URLS.length - 1) await Bun.sleep(sleepMs);
  }

  if (fetchDetails) {
    const listed = [...byId.values()].filter((event) => event.startsAt && isHyderabadEvent(event));
    const sitemapXml = await fetchText(SITEMAP_URL, fetchImpl);
    if (sleepMs > 0) await Bun.sleep(sleepMs);
    const detailUrls = hyderabadSitemapUrls(parseSitemapEventUrls(sitemapXml)).filter((url) => {
      const id = slugFromUrl(url);
      return !id || !byId.get(id)?.startsAt;
    });
    // A partial crawl cannot authorize removal of previously stored events.
    if (detailUrls.length > maxDetailFetches) throw new Error(`District detail crawl exceeds limit ${maxDetailFetches}`);
    let undated = 0;
    for (let i = 0; i < detailUrls.length; i += 1) {
      const url = detailUrls[i]!; // i < detailUrls.length
      const html = await fetchText(url, fetchImpl);
      const detail = parseEventDetailPage(html);
      // District publishes some events before their date is set. Those cannot be listed yet, and one must not stop the whole run.
      if (detail && detail.startsAt === null) {
        undated += 1;
        if (sleepMs > 0) await Bun.sleep(sleepMs);
        continue;
      }
      if (!detail?.startsAt || !Number.isFinite(Date.parse(detail.startsAt)))
        throw new Error(`District detail missing event or start date for ${url}`);
      const previous = byId.get(detail.id);
      byId.set(detail.id, previous ? mergeRaw(previous, detail) : detail);
      if (sleepMs > 0 && i < detailUrls.length - 1) await Bun.sleep(sleepMs);
    }
    if (undated > 0) {
      const count = `${undated} of ${detailUrls.length} District event pages have no start date`;
      console.warn(`${count}. Those events are skipped.`);
      // A failed run delists nothing. Skipping them all would delist what we can no longer read.
      if (undated > MAX_UNDATED && undated > detailUrls.length / 10) throw new Error(count);
    }
    // A listed event is complete but for its host and its tickets, so a page that fails here costs those and not the run.
    let failures = 0;
    for (const event of listed) {
      if (!isDistrictUrl(event.sourceUrl)) continue;
      if (sleepMs > 0) await Bun.sleep(sleepMs);
      try {
        const detail = parseEventDetailPage(await fetchText(event.sourceUrl, fetchImpl));
        failures = 0;
        if (detail?.id === event.id) {
          event.organiserName = detail.organiserName;
          event.tickets = detail.tickets;
        }
      } catch (error) {
        console.warn(`District host and tickets not read for ${event.sourceUrl}:`, String(error));
        failures += 1;
        if (failures === MAX_FAILURES_IN_A_ROW) break;
      }
    }
  }

  return [...byId.values()].filter(isHyderabadEvent);
}

function mergeRaw(a: DistrictRawEvent, b: DistrictRawEvent): DistrictRawEvent {
  return {
    id: a.id,
    title: a.title || b.title,
    sourceUrl: a.sourceUrl || b.sourceUrl,
    description: a.description ?? b.description,
    startsAt: a.startsAt ?? b.startsAt,
    endsAt: a.endsAt ?? b.endsAt,
    venueName: a.venueName ?? b.venueName,
    address: a.address ?? b.address,
    latitude: a.latitude ?? b.latitude,
    longitude: a.longitude ?? b.longitude,
    priceMin: a.priceMin ?? b.priceMin,
    tickets: a.tickets ?? b.tickets,
    imageUrl: a.imageUrl ?? b.imageUrl,
    organiserName: a.organiserName ?? b.organiserName,
  };
}
