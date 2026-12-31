import type { Database } from "bun:sqlite";
import { gettingHome } from "@turnout/contract/gettingHome";
import { HOST_POST_PATH, type HostPostView } from "@turnout/contract/hostPost";
import type { ComponentProps, ReactNode } from "react";
import { AREAS, areaLabel } from "../catalog/area.js";
import { CATEGORIES, categoryLabel } from "../catalog/category.js";
import { type PublishedPlace, publishedPlace } from "../catalog/cityPlace.js";
import { readTickets } from "../catalog/price.js";
import { reviewRollup, visibleReviews } from "../catalog/reviews.js";
import { DAY_MS, formatIstDay, istCalendarDate, startOfDayIst, toIstOffset } from "../utils/time.js";
import { photoUrl } from "./api.js";
import { TAKEDOWN_EMAIL } from "./config.js";
import { currentEditions, loadEdition } from "./editions.js";
import { htmlResponse } from "./html.js";
import { placePhotoPath } from "./placePhoto.js";
import { eventsNear, orderedPlaces } from "./places.js";
import {
  ALL_DAYS,
  collapseRuns,
  emptyFilters,
  facetCounts,
  loadCalledOffEvent,
  loadEligibleEvent,
  loadMoreEvents,
  loadNewcomerDetails,
  loadPublicOrganiser,
  queryListingEvents,
  readFilters,
  stillToCome,
} from "./queries.js";
import { CalledOff, Detail, NotFound, whenWords } from "./site/Detail.js";
import { renderDocument } from "./site/Document.js";
import { instagramUrl, OrganiserPage } from "./site/Host.js";
import { Invite } from "./site/Invite.js";
import { Listing, type NextList } from "./site/Listing.js";
import { ListYourEvent, SentEvent } from "./site/ListYourEvent.js";
import { editionName, editionSummary, NoPicks, PicksBand, PicksPage } from "./site/Picks.js";
import { PlacePage, PlacesPage } from "./site/Places.js";
import type { GrievanceBlock } from "./site/Privacy.js";
import { CARDS, NoTable, TableCard, TableEnd, TablePage, TableStart, TableWord } from "./site/Table.js";
import { publicSourceUrl } from "./source-url.js";
import { isTable, puzzle, type Round } from "./table/puzzle.js";
import type { EventCard, ListingFilters, NewcomerDetails, NowFn, OnView } from "./types.js";
import { listingHref, quickDates, quickDatesOf } from "./viewLinks.js";

/** A chat shows about 80 characters under a link, so a longer line ends after a whole word. */
const shareLine = (text: string): string => (text.length <= 80 ? text : `${text.slice(0, 80).replace(/[\s·]+\S*$/, "")}…`);

export function notFoundPage(): string {
  return renderDocument({ title: "Not found", children: <NotFound /> });
}

/** The filters in a listing's address. The form has a To of its own, so one before From is a To that was forgotten: From's one day is meant. */
function readForm(url: URL): ListingFilters {
  const read = new URL(url);
  const from = read.searchParams.get("from");
  const to = read.searchParams.get("to");
  if (from && to && to < from) read.searchParams.set("to", from);
  return readFilters(read);
}

/** The days the reader chose, in words, or null while the list covers its own. Without an end it runs as many days as the page does. */
function chosenDays({ from, to }: ListingFilters, now: Date, days: "seven" | "30"): string | null {
  if (to) return "on the days you chose";
  return from && from > istCalendarDate(now) ? `for ${days} days from ${formatIstDay(startOfDayIst(from))}` : null;
}

export function listingPage(db: Database, url: URL, now: NowFn): Response {
  const filters = readForm(url);
  const [current] = currentEditions(db, now);
  return listingResponse(db, filters, now, 7, {
    heading: "What’s on",
    lede: `Hyderabad events ${chosenDays(filters, now(), "seven") ?? "for the next seven days"}.`,
    picks: current ? <PicksBand page={current} /> : undefined,
  });
}

interface ProgrammaticRoute {
  area: string | null;
  category: string | null;
  free: boolean;
  weekend: boolean;
  /** Asia/Kolkata calendar-day windows (§11). */
  dayMode: "today" | "tonight" | null;
  title: string;
  lede: string;
}

const WEEK = "In the next seven days.";
const WEEKEND = "Friday to Sunday, across the city.";
/** The last area and the last kind are both "other", which is no name for a page. */
const inArea = (area: string): string => (area === "other" ? "elsewhere in Hyderabad" : `in ${areaLabel(area)}`);
const kindWords = (category: string): string => (category === "other" ? "Other events" : categoryLabel(category));

export function matchProgrammaticRoute(path: string): ProgrammaticRoute | null {
  const areaSet = new Set<string>(AREAS as unknown as string[]);
  const catSet = new Set<string>(CATEGORIES as unknown as string[]);

  if (path === "/this-weekend") {
    return {
      area: null,
      category: null,
      free: false,
      weekend: true,
      dayMode: null,
      title: "This weekend in Hyderabad",
      lede: WEEKEND,
    };
  }
  if (path === "/today") {
    return {
      area: null,
      category: null,
      free: false,
      weekend: false,
      dayMode: "today",
      title: "Today in Hyderabad",
      lede: "Everything still to come today.",
    };
  }
  if (path === "/tonight") {
    return {
      area: null,
      category: null,
      free: false,
      weekend: false,
      dayMode: "tonight",
      title: "Tonight in Hyderabad",
      lede: "From 5 pm tonight.",
    };
  }
  if (path === "/free") {
    return {
      area: null,
      category: null,
      free: true,
      weekend: false,
      dayMode: null,
      title: "Free events in Hyderabad",
      lede: "Free to join, in the next seven days.",
    };
  }

  let m = path.match(/^\/(?:in|hyderabad)\/([^/]+)\/this-weekend$/);
  if (m && areaSet.has(m[1]!)) {
    const area = m[1]!;
    return {
      area,
      category: null,
      free: false,
      weekend: true,
      dayMode: null,
      title: `This weekend ${inArea(area)}`,
      lede: WEEKEND,
    };
  }
  m = path.match(/^\/(?:in|hyderabad)\/([^/]+)$/);
  if (m && areaSet.has(m[1]!)) {
    const area = m[1]!;
    return {
      area,
      category: null,
      free: false,
      weekend: false,
      dayMode: null,
      title: `Events ${inArea(area)}`,
      lede: WEEK,
    };
  }
  m = path.match(/^\/c\/([^/]+)\/this-weekend$/);
  if (m && catSet.has(m[1]!)) {
    const category = m[1]!;
    return {
      area: null,
      category,
      free: false,
      weekend: true,
      dayMode: null,
      title: `${kindWords(category)} this weekend`,
      lede: WEEKEND,
    };
  }
  m = path.match(/^\/c\/([^/]+)$/);
  if (m && catSet.has(m[1]!)) {
    const category = m[1]!;
    return {
      area: null,
      category,
      free: false,
      weekend: false,
      dayMode: null,
      title: `${kindWords(category)} in Hyderabad`,
      lede: WEEK,
    };
  }
  m = path.match(/^\/(?:in|hyderabad)\/([^/]+)\/c\/([^/]+)$/);
  if (m && areaSet.has(m[1]!) && catSet.has(m[2]!)) {
    const area = m[1]!;
    const category = m[2]!;
    return {
      area,
      category,
      free: false,
      weekend: false,
      dayMode: null,
      title: `${kindWords(category)} ${inArea(area)}`,
      lede: WEEK,
    };
  }
  return null;
}

export function programmaticListingPage(db: Database, url: URL, now: NowFn, prog: ProgrammaticRoute): Response {
  const filters = readForm(url);
  // The form on Tonight comes back here to keep the evening. With days filled in, those are what the reader asks for.
  if (prog.dayMode === "tonight" && (filters.from || filters.to)) return listingPage(db, url, now);
  filters.area = prog.area ?? filters.area;
  filters.category = prog.category ?? filters.category;
  if (prog.free) filters.free = true;
  let defaultDays = 7;
  const quick = prog.weekend ? "weekend" : prog.dayMode;
  if (quick) {
    Object.assign(filters, quickDates(quick, now()));
    defaultDays = 0;
  }
  let lede: string | null = prog.lede;
  if (prog.weekend && filters.area) lede = "Friday to Sunday.";
  const chosen = quick ? null : chosenDays(filters, now(), "seven");
  if (chosen) lede = `Events ${chosen}.`;
  // The pages of a kind or an area are for a search, and one with nothing on it is not there. The rest are in the row of quick choices.
  const missing = prog.area !== null || prog.category !== null;
  return listingResponse(db, filters, now, defaultDays, { heading: prog.title, lede, whenEmpty: missing ? "missing" : "noindex" });
}

/** Past the end its source gave, or a day past the start of one with no end, since some run late into the night. */
function isOver(row: EventCard, now: Date): boolean {
  const start = Date.parse(row.startsAt);
  const end = row.endsAt ? Date.parse(row.endsAt) : Number.NaN;
  return now.getTime() >= (end > start ? end : start + DAY_MS);
}

/** /e/<id>, and /i/<id> with `asInvite`: the same page under an invite, while the event is still on. */
export function detailPage(db: Database, publicId: string, origin: string, now: NowFn, onView?: OnView, asInvite = false): Response {
  const row = loadEligibleEvent(db, publicId, now);
  if (!row) return calledOffPage(db, publicId, origin, now);
  const { reviews } = visibleReviews(db, row.id, undefined, DETAIL_REVIEWS);
  const rollups = {
    rollup: reviewRollup(db, "event", row.id),
    reviews,
    host: row.organiserId === null ? null : reviewRollup(db, "organiser", row.organiserId),
    series: row.seriesId === null ? null : reviewRollup(db, "series", row.seriesId),
  };
  const home = gettingHome({
    point: row.latitude !== null && row.longitude !== null ? { lat: row.latitude, lng: row.longitude } : null,
    startsAt: row.timeKind === "date-only" ? null : row.startsAt,
    endsAt: row.endsAt,
    now: now().getTime(),
  });
  const html = renderDetail(row, origin, asInvite, {
    host: loadNewcomerDetails(db, row.id, now()),
    reviews: rollups,
    over: isOver(row, now()),
    home,
    more: loadMoreEvents(db, row, now()),
  });
  onView?.("event", row.id);
  return htmlResponse(html);
}

/** The page of an event the operator called off. People come to it from a link they were sent, and it is not counted as a view. */
function calledOffPage(db: Database, publicId: string, origin: string, now: NowFn): Response {
  const row = loadCalledOffEvent(db, publicId);
  if (!row) return htmlResponse(notFoundPage(), 404);
  const host = loadNewcomerDetails(db, row.id, now());
  return htmlResponse(
    renderDocument({
      title: row.title,
      share: { description: "Called off. This event is not happening.", url: `${origin}/e/${row.publicId}`, image: null },
      jsonLd: buildEventJsonLd(row, host, origin, "called_off"),
      children: <CalledOff row={row} />,
    }),
  );
}

export function organiserPage(db: Database, url: URL, now: NowFn, slug: string, onView?: OnView): Response {
  const organiser = loadPublicOrganiser(db, slug);
  if (!organiser) return htmlResponse(notFoundPage(), 404);
  const filters = readFilters(url);
  filters.organiserId = organiser.id;
  const rows = queryListingEvents(db, filters, now, 200, ALL_DAYS);
  const html = renderDocument({
    title: organiser.name,
    share: {
      description: shareLine(`Dates in Hyderabad with ${organiser.name}`),
      url: `${url.origin}/o/${organiser.slug}`,
      image: firstPhoto(rows),
    },
    children: (
      <OrganiserPage organiser={organiser} entries={collapseRuns(rows, now())} rating={reviewRollup(db, "organiser", organiser.id)} />
    ),
  });
  onView?.("host", organiser.id);
  return htmlResponse(html);
}

const firstPhoto = (rows: EventCard[]): string | null => rows.map(photoUrl).find((photo) => photo !== null) ?? null;

/** /picks/<slug>. An edition that is over keeps its page, because its link was shared. */
export function picksPage(db: Database, slug: string, origin: string, now: NowFn): Response {
  const page = loadEdition(db, slug, now);
  if (!page) return htmlResponse(notFoundPage(), 404);
  const image = firstPhoto(page.items.map(({ event }) => event));
  return htmlResponse(
    renderDocument({
      title: editionName(page),
      share: { description: editionSummary(page), url: `${origin}/picks/${page.edition.slug}`, image },
      children: <PicksPage page={page} />,
    }),
  );
}

/** /picks: on to the current edition, and not for good, because next week it is another one. */
export function picksIndex(db: Database, now: NowFn): Response {
  const [current] = currentEditions(db, now);
  if (current) return new Response(null, { status: 302, headers: { location: `/picks/${current.edition.slug}` } });
  return htmlResponse(renderDocument({ title: "Picks", children: <NoPicks /> }));
}

const toTable = (table: number): Response =>
  new Response(null, { status: 303, headers: { location: `/table/${table}`, "cache-control": "no-store" } });

/** The number in an address, or null. Only the four digits themselves are a table: no sign, space or fraction. */
const readTable = (value: string): number | null => (/^\d{4}$/.test(value) && isTable(Number(value)) ? Number(value) : null);

const noTable = (): Response => htmlResponse(renderDocument({ title: "No such table", noindex: true, children: <NoTable /> }), 404);

/** /table, and with `?number=` the way to that table. */
export function tableStartPage(url: URL): Response {
  const typed = url.searchParams.get("number");
  const table = readTable(typed?.trim() ?? "");
  if (table !== null) return toTable(table);
  const html = renderDocument({
    title: "A game for your table",
    canonical: "/table",
    share: {
      description: "Three or four people, one table, 15 minutes. Everyone holds a part of the answer.",
      url: `${url.origin}/table`,
      image: null,
    },
    children: <TableStart isWrong={typed !== null} />,
  });
  return htmlResponse(html);
}

/** /table/new: a table nobody chose, so two groups in one cafe hardly ever get the same one. */
export const newTable = (): Response => toTable(1000 + (crypto.getRandomValues(new Uint32Array(1))[0]! % 9000));

export function tablePage(number: string, url: URL): Response {
  const table = readTable(number);
  if (table === null) return noTable();
  const address = `${url.origin}/table/${table}`;
  const children = <TablePage table={table} address={address} host={url.host} />;
  return htmlResponse(renderDocument({ title: `Table ${table}`, noindex: true, children }));
}

/** A card, or two for one person. The round and what was tapped are in the address and nowhere else, and neither is ever printed back. */
export function tableCardPage(number: string, hand: string, url: URL): Response {
  const table = readTable(number);
  const cards = CARDS.get(hand);
  if (table === null || !cards) return noTable();
  const asked = url.searchParams.get("round");
  const props = { table, cards, path: `/table/${table}/${hand}` };
  const show = (title: string, children: ReactNode) =>
    htmlResponse(renderDocument({ title: `${title} · Table ${table}`, noindex: true, children }));
  if (asked === "end") return show("The end", <TableEnd {...props} origin={url.origin} />);
  const round = (["1", "2", "3"].includes(asked ?? "") ? Number(asked) : 1) as Round;
  const puzzled = puzzle(table, round);
  const tapped = url.searchParams.get("answer");
  const title = puzzled.theme.day;
  if (tapped === String(puzzled.answer + 1)) return show(`${title}, solved`, <TableWord {...props} round={round} puzzle={puzzled} />);
  const isWrong = tapped !== null && /^[1-4]$/.test(tapped);
  return show(title, <TableCard {...props} round={round} puzzle={puzzled} isWrong={isWrong} />);
}

/** /list-your-event, and the private page of what a host sent, with the cards of what came of it. */
export function listYourEventPage(
  db: Database,
  view: Exclude<HostPostView, { page: "missing" }>,
  origin: string,
  now: NowFn,
  grievance: GrievanceBlock | null,
): string {
  const email = grievance?.email ?? TAKEDOWN_EMAIL;
  if (view.page === "form")
    return renderDocument({
      title: "List your event",
      canonical: HOST_POST_PATH,
      share: { description: "Paste your post and we read the details. Free, and no account.", url: origin + HOST_POST_PATH, image: null },
      children: <ListYourEvent view={view} email={email} />,
    });
  // A past event stays in `listable_event` for its own page. Here it has nothing left to share.
  const events = view.eventIds.flatMap((id) => loadEligibleEvent(db, id, now) ?? []).filter((event) => !isOver(event, now()));
  const address = `${origin}${HOST_POST_PATH}/${view.code}`;
  return renderDocument({
    title: "The event you sent",
    children: <SentEvent view={view} events={events} address={address} email={email} />,
  });
}

/** /places: every published place. With none it says so. */
export function placesPage(db: Database, origin: string): Response {
  const places = orderedPlaces(db);
  const [first] = places;
  return htmlResponse(
    renderDocument({
      title: "Places to go on your own",
      canonical: "/places",
      share: {
        description: "Places in Hyderabad for a day on your own. No event needed.",
        url: `${origin}/places`,
        image: first ? origin + placePhotoPath(first.photo.key) : null,
      },
      children: <PlacesPage places={places} />,
    }),
  );
}

export function placePage(db: Database, slug: string, origin: string, now: NowFn): Response {
  const place = publishedPlace(db, slug);
  if (!place) return htmlResponse(notFoundPage(), 404);
  const url = `${origin}/places/${place.slug}`;
  const image = origin + placePhotoPath(place.photo.key);
  return htmlResponse(
    renderDocument({
      title: place.name,
      canonical: `/places/${place.slug}`,
      share: { description: place.line, url, image },
      jsonLd: buildPlaceJsonLd(place, url, image),
      children: <PlacePage place={place} nearby={eventsNear(db, place, now)} />,
    }),
  );
}

/** schema.org/TouristAttraction with what we know and nothing else: no hours, no price, no rating. */
function buildPlaceJsonLd(place: PublishedPlace, url: string, image: string): object {
  const { photo } = place;
  return {
    "@context": "https://schema.org",
    "@type": "TouristAttraction",
    name: place.name,
    description: place.line,
    url,
    geo: { "@type": "GeoCoordinates", latitude: place.lat, longitude: place.lng },
    address: { "@type": "PostalAddress", addressLocality: "Hyderabad", addressCountry: "IN" },
    image: {
      "@type": "ImageObject",
      contentUrl: image,
      creditText: photo.author,
      license: photo.licenceUrl,
      acquireLicensePage: photo.sourceUrl,
    },
    ...(place.officialUrl ? { sameAs: place.officialUrl } : {}),
  };
}

/** The latest visible reviews an event page shows under its rating. */
const DETAIL_REVIEWS = 5;

export function venuePage(db: Database, url: URL, now: NowFn, slug: string): Response {
  const nameKey = slug.replace(/-/g, " ");
  const venue = db.prepare("SELECT id, name FROM venue WHERE name_key = ?").get(nameKey) as { id: string; name: string } | null | undefined;
  if (!venue) return htmlResponse(notFoundPage(), 404);
  const filters = readForm(url);
  filters.venueId = venue.id;
  const at = `/v/${encodeURIComponent(slug)}`;
  const chosen = chosenDays(filters, now(), "30");
  return listingResponse(db, filters, now, 30, {
    heading: `Events at ${venue.name}`,
    lede: chosen ? `Events ${chosen}.` : "In the next 30 days.",
    at,
    // Its own form can ask for something it does not have, and that is an answer, not a missing page.
    whenEmpty: listingHref(filters, now(), at) === at ? "missing" : "noindex",
  });
}

/** The nearest list that has something in it, for a page whose own days have nothing. */
function nextList(db: Database, filters: ListingFilters, now: NowFn): NextList | null {
  const own = quickDatesOf(filters, now());
  for (const [choice, label] of [
    ["weekend", "this weekend"],
    ["week", "the next 7 days"],
  ] as const) {
    const other = { ...emptyFilters(), ...quickDates(choice, now()) };
    if (choice !== own && queryListingEvents(db, stillToCome(other, now()), now, 1, 0).length > 0)
      return { label, href: listingHref(other, now()) };
  }
  return null;
}

/** The most events one page lists. */
const LISTING_ROWS = 200;

interface ListingPage {
  heading: string;
  lede: string | null;
  at?: string;
  picks?: ReactNode;
  /** What a page with no events is: not there, or there and kept out of search results. Unset, a page like any other. */
  whenEmpty?: "missing" | "noindex";
}

function listingResponse(
  db: Database,
  filters: ListingFilters,
  now: NowFn,
  defaultDays: number,
  { whenEmpty, ...page }: ListingPage,
): Response {
  const ahead = stillToCome(filters, now());
  const rows = queryListingEvents(db, ahead, now, LISTING_ROWS, defaultDays);
  const empty = rows.length === 0;
  if (empty && whenEmpty === "missing") return htmlResponse(notFoundPage(), 404);
  return htmlResponse(
    renderDocument({
      title: page.heading,
      noindex: empty && whenEmpty === "noindex",
      children: (
        <Listing
          {...page}
          entries={collapseRuns(rows, now())}
          capped={rows.length === LISTING_ROWS}
          filters={filters}
          facets={facetCounts(db, ahead, now, defaultDays)}
          now={now()}
          next={empty ? nextList(db, filters, now) : null}
        />
      ),
    }),
  );
}

function renderDetail(
  row: EventCard,
  origin: string,
  asInvite: boolean,
  about: Omit<ComponentProps<typeof Detail>, "row" | "invite">,
): string {
  const { host, over } = about;
  const invited = asInvite && !over;
  const when = [whenWords(row), row.venueName].filter(Boolean).join(" · ");
  return renderDocument({
    title: invited ? `You're invited: ${row.title}` : row.title,
    share: {
      description: shareLine(over ? `This event is over. ${when}` : when),
      url: `${origin}/${invited ? "i" : "e"}/${row.publicId}`,
      image: photoUrl(row),
    },
    noindex: invited,
    jsonLd: invited ? undefined : buildEventJsonLd(row, host, origin, over ? "over" : "on"),
    children: (
      <Detail
        {...about}
        row={row}
        invite={invited ? <Invite title={row.title} when={whenWords(row)} url={`${origin}/e/${row.publicId}`} /> : null}
      />
    ),
  });
}

/** data-model.md §10.3 schema.org/Event, for a listed event or one that was called off. Only one that is still on has offers. */
function buildEventJsonLd(row: EventCard, host: NewcomerDetails, origin: string, state: "on" | "over" | "called_off"): object {
  const startLocal = row.timeKind === "date-only" ? istCalendarDate(new Date(row.startsAt)) : toIstOffset(row.startsAt);
  const offersUrl = publicSourceUrl(row.sourceUrl);
  const offers: Record<string, unknown> = {
    "@type": "Offer",
    priceCurrency: "INR",
    availability: "https://schema.org/InStock",
  };
  if (offersUrl) offers.url = offersUrl;
  const tickets = readTickets(row.tickets);
  if (row.isFree === 1) {
    offers.price = "0";
  } else if (row.priceMin != null) {
    offers.price = String(row.priceMin);
  }

  const postal: Record<string, unknown> = {
    "@type": "PostalAddress",
    addressLocality: "Hyderabad",
    addressRegion: "TS",
    addressCountry: "IN",
  };
  const street = row.address?.trim();
  if (street) postal.streetAddress = street;

  const place: Record<string, unknown> = {
    "@type": "Place",
    name: row.venueName,
    address: postal,
  };
  if (row.latitude != null && row.longitude != null) {
    place.geo = {
      "@type": "GeoCoordinates",
      latitude: row.latitude,
      longitude: row.longitude,
    };
  }

  const eventUrl = origin ? `${origin}/e/${row.publicId}` : `/e/${row.publicId}`;
  const jsonLd: Record<string, unknown> = {
    "@context": "https://schema.org",
    "@type": "Event",
    name: row.title,
    startDate: startLocal,
    eventStatus: `https://schema.org/${state === "called_off" ? "EventCancelled" : "EventScheduled"}`,
    eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
    location: place,
    description: row.description ?? row.title,
    url: eventUrl,
  };
  // With tickets, each is an offer under its own name, so no one's price stands for everybody's.
  const ticketOffers = tickets.map((ticket) => ({
    ...offers,
    name: ticket.name,
    price: String(ticket.price),
    availability: `https://schema.org/${ticket.sold_out ? "SoldOut" : "InStock"}`,
  }));
  if (state === "on") jsonLd.offers = ticketOffers.length > 0 ? ticketOffers : offers;
  if (host.organiserName && host.organiserSlug) {
    const sameAs = [host.instagram ? instagramUrl(host.instagram) : null, host.website].filter((link): link is string => link !== null);
    jsonLd.organizer = {
      "@type": "Organization",
      name: host.organiserName,
      url: `${origin}/o/${host.organiserSlug}`,
      ...(sameAs.length ? { sameAs } : {}),
    };
  }
  // Omit endDate when missing or end ≤ start (invalid for schema.org/Event).
  if (row.endsAt) {
    const startMs = Date.parse(row.startsAt);
    const endMs = Date.parse(row.endsAt);
    if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
      jsonLd.endDate = toIstOffset(row.endsAt);
    }
  }
  return jsonLd;
}
