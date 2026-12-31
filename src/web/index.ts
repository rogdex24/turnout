import type { Database } from "bun:sqlite";
import type { HostPostView } from "@turnout/contract/hostPost";
import { PLACES_MIN } from "@turnout/contract/places";
import { publishedPlaces } from "../catalog/cityPlace.js";
import { analyticsJs, type WebAnalytics } from "./analytics.js";
import {
  currentEditionsApi,
  editionApi,
  eventsApiDetail,
  eventsApiList,
  jsonResponse,
  listAreasTool,
  listVenuesTool,
  organiserApiDetail,
  placeApi,
  placesApi,
  whatsOnThisWeekendTool,
} from "./api.js";
import { type AppLinksConfig, aasaResponse, assetlinksResponse } from "./appLinks.js";
import { faviconResponse, touchIconResponse } from "./brand.js";
import { deleteAccountPage } from "./deleteAccount.js";
import { categoryOrAreaIcsFeed, eventIcs, eventsIcsFeed, llmsTxt, robotsTxt, sitemapXml, textResponse } from "./feeds.js";
import { fontResponse } from "./fonts.js";
import { htmlResponse } from "./html.js";
import { iconSpriteResponse } from "./icons.js";
import { PublicInputError } from "./input.js";
import { mapApi } from "./map/api.js";
import { assetResponse, mapAssetsNow } from "./map/assets.js";
import { mapPage } from "./map/server.js";
import {
  detailPage,
  listingPage,
  listYourEventPage,
  matchProgrammaticRoute,
  newTable,
  notFoundPage,
  organiserPage,
  picksIndex,
  picksPage,
  placePage,
  placesPage,
  programmaticListingPage,
  tableCardPage,
  tablePage,
  tableStartPage,
  venuePage,
} from "./pages.js";
import { type GrievanceBlock, privacyPage } from "./privacy.js";
import { mergedId } from "./queries.js";
import { termsPage } from "./terms.js";
import type { NowFn, OnView } from "./types.js";

interface RouteContext {
  db: Database;
  url: URL;
  now: NowFn;
  options: SiteOptions;
  /** Decoded capture groups from the matching pattern. */
  params: [string, ...string[]];
}

/** What the host passes in that the database does not hold. */
export interface SiteOptions {
  /** The grievance officer, shown on /privacy. Null reads as "Details not set". */
  grievance?: GrievanceBlock | null;
  /** The values for the app links files under /.well-known. Unset, both files are 404. */
  appLinks?: AppLinksConfig;
  /** Told about each event and host page served, so the host can count it. The site itself writes nothing. */
  onView?: OnView;
  /** PostHog on every page but an invite. Unset, no page carries an analytics script. */
  analytics?: WebAnalytics;
}

/** Returns null to decline, letting the next route try. */
type RouteHandler = (context: RouteContext) => Response | null;

/**
 * robots.txt, sitemap.xml and llms.txt are defined at one exact path, so they
 * decline the trailing-slash form every other route accepts.
 */
function exactPath(canonical: string, handle: RouteHandler): RouteHandler {
  return (context) => (context.url.pathname === canonical ? handle(context) : null);
}

/** A saved sample of the JSON API, not a page of the site. */
const PREVIEW = /^\/(?:preview|samples\/api-preview\.html)$/;

/**
 * Matched in order, so a more specific pattern must come first: /e/x.ics
 * before /e/x, and the programmatic routes before the event detail page.
 */
const ROUTES: Array<[RegExp, RouteHandler]> = [
  [
    PREVIEW,
    () =>
      new Response(Bun.file(new URL("../../samples/api-preview.html", import.meta.url)), {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
      }),
  ],

  [/^\/privacy$/, ({ options }) => privacyPage(options.grievance ?? null)],
  [/^\/delete-account$/, ({ options }) => deleteAccountPage(options.grievance ?? null)],
  [/^\/terms$/, ({ options }) => termsPage(options.grievance ?? null)],

  // Fetched by the phone to check that go.<host> links belong to the app. Exact paths, and a 404 (never a redirect) until set.
  [/^\/\.well-known\/assetlinks\.json$/, exactPath("/.well-known/assetlinks.json", ({ options }) => assetlinksResponse(options.appLinks))],
  [
    /^\/\.well-known\/apple-app-site-association$/,
    exactPath("/.well-known/apple-app-site-association", ({ options }) => aasaResponse(options.appLinks)),
  ],

  [/^\/favicon\.svg$/, exactPath("/favicon.svg", () => faviconResponse())],
  // Browsers ask for /favicon.ico before reading the page head; point them at the SVG.
  [/^\/favicon\.ico$/, () => new Response(null, { status: 301, headers: { location: "/favicon.svg" } })],

  [/^\/apple-touch-icon\.png$/, exactPath("/apple-touch-icon.png", () => touchIconResponse())],

  [/^\/llms\.txt$/, exactPath("/llms.txt", ({ url }) => textResponse(llmsTxt(url.origin), "text/plain; charset=utf-8"))],
  [/^\/robots\.txt$/, exactPath("/robots.txt", ({ url }) => textResponse(robotsTxt(url.origin), "text/plain; charset=utf-8"))],
  [
    /^\/sitemap\.xml$/,
    exactPath("/sitemap.xml", ({ db, url, now }) => textResponse(sitemapXml(db, url.origin, now), "application/xml; charset=utf-8")),
  ],

  [/^\/events\.ics$/, ({ db, url, now }) => eventsIcsFeed(db, url, now)],
  [/^\/feeds\/([^/]+)\.ics$/, ({ db, url, now, params }) => categoryOrAreaIcsFeed(db, params[0], url, now)],

  [/^\/api\/events$/, ({ db, url, now }) => eventsApiList(db, url, now)],
  [/^\/assets\/((?:map|chunk)\.[0-9a-z]+\.(?:js|css)|maplibre-worker\.js)$/, ({ params }) => assetResponse(`/assets/${params[0]}`)],
  [/^\/assets\/fonts\/inter-(?:latin|rupee)\.[0-9a-f]+\.woff2$/, ({ url }) => fontResponse(url.pathname)],
  [/^\/assets\/icons\/categories\.[0-9a-f]+\.svg$/, ({ url }) => iconSpriteResponse(url.pathname)],
  [/^\/map$/, ({ db, url, now }) => mapPage(db, url, now, mapAssetsNow())],
  [/^\/api\/map$/, ({ db, url, now }) => mapApi(db, url, now)],
  [
    /^\/api\/events\/([^/]+)$/,
    ({ db, url, now, params }) => eventsApiDetail(db, params[0], url.origin, now, url.searchParams.get("called_off") === "1"),
  ],
  [/^\/api\/organisers\/([^/]+)$/, ({ db, url, params }) => organiserApiDetail(db, params[0], url.origin)],
  [/^\/api\/editions\/current$/, ({ db, url, now }) => currentEditionsApi(db, url.origin, now)],
  [/^\/api\/editions\/([^/]+)$/, ({ db, url, now, params }) => editionApi(db, params[0], url.origin, now)],

  [/^\/api\/places$/, ({ db, url }) => placesApi(db, url.origin)],
  [/^\/api\/places\/([^/]+)$/, ({ db, url, now, params }) => placeApi(db, params[0], url.origin, now)],

  // Thin HTTP tool endpoints matching data-model 10.4 names (full MCP transport deferred).
  [/^\/tools\/search_events$/, ({ db, url, now }) => eventsApiList(db, url, now)],
  [
    /^\/tools\/get_event$/,
    ({ db, url, now }) => {
      const id = url.searchParams.get("id") ?? url.searchParams.get("slug");
      return id ? eventsApiDetail(db, id, url.origin, now) : jsonResponse({ error: "missing_id" }, 400);
    },
  ],
  [/^\/tools\/get_event\/([^/]+)$/, ({ db, url, now, params }) => eventsApiDetail(db, params[0], url.origin, now)],
  [/^\/tools\/whats_on_this_weekend$/, ({ db, url, now }) => whatsOnThisWeekendTool(db, url, now)],
  [/^\/tools\/list_venues$/, ({ db, url, now }) => listVenuesTool(db, url, now)],
  [/^\/tools\/list_areas$/, ({ db, now }) => listAreasTool(db, now)],

  // The page, the invite and the calendar file of an event that dedupe merged into another. Its old address was shared, so it leads to
  // the other one. A browser carries the names after the # over to the new address.
  [
    /^\/([ei])\/([^/]+?)(\.ics|)$/,
    ({ db, url, now, params }) => {
      const [page, id, suffix] = params as [string, string, string];
      const moved = mergedId(db, id, now);
      if (moved === null) return null;
      const headers = { location: `/${page}/${encodeURIComponent(moved)}${suffix}${url.search}`, "access-control-allow-origin": "*" };
      return new Response(null, { status: 302, headers });
    },
  ],
  [/^\/e\/([^/]+)\.ics$/, ({ db, url, now, params }) => eventIcs(db, params[0], url.origin, now)],
  [/^\/i\/([^/]+)$/, ({ db, url, now, params, options }) => detailPage(db, params[0], url.origin, now, options.onView, true)],
  [/^\/v\/([^/]+)$/, ({ db, url, now, params }) => venuePage(db, url, now, params[0])],
  [/^\/o\/([^/]+)$/, ({ db, url, now, params, options }) => organiserPage(db, url, now, params[0], options.onView)],
  [/^\/picks$/, ({ db, now }) => picksIndex(db, now)],
  [/^\/picks\/([^/]+)$/, ({ db, url, now, params }) => picksPage(db, params[0], url.origin, now)],
  [/^\/places$/, ({ db, url }) => placesPage(db, url.origin)],
  [/^\/places\/([^/]+)$/, ({ db, url, now, params }) => placePage(db, params[0], url.origin, now)],
  [/^\/table$/, ({ url }) => tableStartPage(url)],
  [/^\/table\/new$/, () => newTable()],
  [/^\/table\/([^/]+)$/, ({ url, params }) => tablePage(params[0], url)],
  [/^\/table\/([^/]+)\/([^/]+)$/, ({ url, params }) => tableCardPage(params[0], params[1] ?? "", url)],
  [/^\/$/, ({ db, url, now }) => listingPage(db, url, now)],

  // Programmatic listing pages (spec 11). Its own matcher decides, so this
  // declines rather than matching a pattern.
  [
    /^\//,
    ({ db, url, now }) => {
      const route = matchProgrammaticRoute(normalizePath(url.pathname));
      return route ? programmaticListingPage(db, url, now, route) : null;
    },
  ],

  [/^\/e\/([^/]+)$/, ({ db, url, now, params, options }) => detailPage(db, params[0], url.origin, now, options.onView)],
];

/** A trailing slash never changes the resource, so strip it once here instead of in every route. */
function normalizePath(pathname: string): string {
  const trimmed = pathname.replace(/\/+$/, "");
  return trimmed === "" ? "/" : trimmed;
}

/** Takes the footer's way to the places out of an HTML answer until the app would show its own. Here, so no page's handler has to ask. */
function withPlacesLink(response: Response, db: Database): Response {
  if (!response.headers.get("content-type")?.startsWith("text/html") || publishedPlaces(db).length >= PLACES_MIN) return response;
  return new HTMLRewriter().on("#places-link", { element: (link) => void link.remove() }).transform(response);
}

/**
 * An invite and a table's own pages, and any answer under their paths. PostHog reads the whole address in the browser: on an invite the
 * names are in it, and at a table its number and what was tapped, of which we promise to keep nothing.
 */
const NO_ANALYTICS = /^\/(?:i(?:\/|$)|table\/)/;

/**
 * A page tells the next one its whole address, and PostHog on that page would send it as the referrer: the table, the card and what was
 * tapped. So no answer under /table/ is named to the page after it.
 */
function withoutReferrer(response: Response, path: string): Response {
  if (path.startsWith("/table/")) response.headers.set("referrer-policy", "no-referrer");
  return response;
}

/** Puts the PostHog snippet at the end of the head of an HTML answer. The one place it is printed, so no page can miss it. */
function withAnalytics(response: Response, path: string, analytics: WebAnalytics | undefined): Response {
  if (!analytics || NO_ANALYTICS.test(path) || !response.headers.get("content-type")?.startsWith("text/html")) return response;
  const script = `<script>${analyticsJs(analytics)}</script>`;
  return new HTMLRewriter().on("head", { element: (head) => void head.append(script, { html: true }) }).transform(response);
}

/** The proxy ends TLS, so a page it served over https reaches us as http, and every address we print would say so. */
function publicUrl(request: Request): URL {
  const url = new URL(request.url);
  if (request.headers.get("x-forwarded-proto") === "https") url.protocol = "https:";
  return url;
}

/**
 * /list-your-event and a sender's private page. The host reads the form and stores what was sent, because the site writes nothing, and
 * asks for the page here. Never with PostHog, which must not see pasted words or a private address.
 */
export function hostPostPage(
  db: Database,
  request: Request,
  view: HostPostView,
  status: number,
  now: NowFn,
  grievance: GrievanceBlock | null,
): Response {
  const html = view.page === "missing" ? notFoundPage() : listYourEventPage(db, view, publicUrl(request).origin, now, grievance);
  return withPlacesLink(htmlResponse(html, status), db);
}

export function siteResponse(db: Database, request: Request, now: NowFn = () => new Date(), options: SiteOptions = {}): Response {
  try {
    const url = publicUrl(request);
    // Validate encoding even on a path that no route matches.
    decodeURIComponent(url.pathname);
    decodeURIComponent(url.search);
    const path = normalizePath(url.pathname);
    const finish = (response: Response) => withAnalytics(withPlacesLink(withoutReferrer(response, path), db), path, options.analytics);
    for (const [pattern, handle] of ROUTES) {
      const match = pattern.exec(path);
      if (!match) continue;
      // Every pattern that reads params[0] has a mandatory capture group.
      const response = handle({
        db,
        url,
        now,
        options,
        params: match.slice(1).map((part) => decodeURIComponent(part!)) as [string, ...string[]],
      });
      if (response) return pattern === PREVIEW ? response : finish(response);
    }
    return finish(htmlResponse(notFoundPage(), 404));
  } catch (error) {
    if (!(error instanceof PublicInputError) && !(error instanceof URIError)) throw error;
    const response = jsonResponse({ error: "invalid_input" }, 400);
    response.headers.set("cache-control", "no-store");
    return response;
  }
}
