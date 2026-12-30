/**
 * Which links may open which screen. Every link the phone hands the app goes through `resolveSystemPath`, which returns an app route
 * or "/" (Home). Nothing the link says is passed on except an event id or the slug of an edition or a place that has been checked and, for Storybook, a plain story id.
 */
import { NOTICE_KINDS } from "@turnout/contract/app/notices";
import { inviteFragment } from "@turnout/contract/inviteLink";

export interface LinkContext {
  /** `go.<host>`, from the build. Null until the domain exists, and then no https link is accepted. */
  linkHost: string | null;
  /** The build's own scheme (`turnout`, `turnout-e2e`, ...). Other schemes are refused. */
  scheme: string;
  /** True in a development build, which needs the dev client launcher's own links. */
  devClient: boolean;
  /** True only in the e2e build, which has a link that acts as a tapped notification (`push?kind=..&noticeId=..&planId=..&eventId=..`) so a flow can test the routing. */
  pushHook?: boolean;
}

const MAX_LINK_LENGTH = 2048;
// An event id or slug: letters, digits, `_` and `-`, starting with a letter or digit. No dots, so no `..` and no file suffix.
const EVENT_ID = "[A-Za-z0-9][A-Za-z0-9_-]{0,127}";
const EVENT_ID_ONLY = new RegExp(`^${EVENT_ID}$`);
const WEB_PATH = new RegExp(`^/e/(${EVENT_ID})(/go)?/?$`);
const SCHEME_PATH = new RegExp(`^(?:event|show|e)/(${EVENT_ID})(/go)?/?$`);
// `/show/x` is the route before the guide app; a link or a saved path that still names it opens the event.
const APP_PATH = new RegExp(`^/(?:event|show)/(${EVENT_ID})(/go)?/?$`);
const PUSH_ID = /^[A-Za-z0-9_-]{1,40}$/;
const STORY_ID = /^[A-Za-z0-9_-]{1,100}$/;
const LINK_HOST = /^go(?:\.[a-z0-9](?:[a-z0-9-]*[a-z0-9])?){2,}$/;

const SLUG = "[a-z0-9][a-z0-9-]{0,99}";
const SLUG_ONLY = new RegExp(`^${SLUG}$`);
/** An edition of picks or a place: the same path on the site, in the scheme and in the app. */
const PAGE = new RegExp(`^/?((?:picks|places)/${SLUG})/?$`);

/** The host written as `go.<domain>`, lower-cased, or null when it is not one. */
export function normalizeLinkHost(value: string | undefined): string | null {
  const host = value?.trim().toLowerCase();
  return host && LINK_HOST.test(host) ? host : null;
}

/** A shared `/go` link from the go-together days, or an old `show/` link, still opens its event. */
function eventRoute(id: string): string {
  return `/event/${id}`;
}

function pageRoute(path: string): string | null {
  const page = PAGE.exec(path);
  return page && `/${page[1]}`;
}

/** An event page, an edition of picks or a place. */
function webRoute(path: string): string | null {
  const page = pageRoute(path);
  if (page !== null) return page;
  const match = WEB_PATH.exec(path);
  return match === null ? null : eventRoute(match[1] as string);
}

function fromWeb(input: string, ctx: LinkContext): string | null {
  if (ctx.linkHost === null) return null;
  // The authority is everything up to the first `/`, `?` or `#`, so a user, a port or a look-alike suffix makes it differ from the host.
  const parts = /^https:\/\/([^/?#]*)([^?#]*)(?:\?[^#]*)?(?:#.*)?$/i.exec(input);
  if (parts === null || parts[1]?.toLowerCase() !== ctx.linkHost) return null;
  return webRoute(parts[2] ?? "");
}

/** The e2e push link, as a route with only the fields a push carries. Anything that is not one of ours is Home. */
function pushHookRoute(query: string): string {
  const params = new URLSearchParams(query);
  const kind = params.get("kind");
  const noticeId = params.get("noticeId");
  const planId = params.get("planId");
  const eventId = params.get("eventId");
  if (kind === null || !NOTICE_KINDS.some((known) => known === kind)) return "/";
  if (noticeId === null || !PUSH_ID.test(noticeId) || (planId !== null && !PUSH_ID.test(planId))) return "/";
  if (eventId !== null && !EVENT_ID_ONLY.test(eventId)) return "/";
  return `/push?${new URLSearchParams({ kind, noticeId, ...(planId === null ? {} : { planId }), ...(eventId === null ? {} : { eventId }) }).toString()}`;
}

function fromScheme(input: string, rest: string, ctx: LinkContext): string | null {
  if (ctx.devClient && rest.startsWith("expo-development-client")) return input;
  // `turnout://show/x` and `turnout:///show/x` mean the same thing.
  const body = rest.startsWith("/") ? rest.slice(1) : rest;
  const [path = "", query = ""] = body.split("#")[0]?.split("?", 2) ?? [];
  if (path === "" || path === "/") return "/";
  if (path === "storybook") {
    // Split by hand: React Native's URLSearchParams does not implement get on every version we ship.
    const params = new Map(query.split("&").map((pair) => pair.split("=", 2) as [string, string | undefined]));
    const story = params.get("story");
    if (story === undefined || !STORY_ID.test(story)) return "/storybook";
    // device=1 comes from the visual capture link: the story follows the device theme and text size.
    return params.get("device") === "1" ? `/storybook?story=${story}&device=1` : `/storybook?story=${story}`;
  }
  if (path === "push" && ctx.pushHook) return pushHookRoute(query);
  const page = pageRoute(path);
  if (page !== null) return page;
  const match = SCHEME_PATH.exec(path);
  return match === null ? null : eventRoute(match[1] as string);
}

// A path inside the app, as the router hands it back for a link it has already read. It needs the same checks as any other link.
function fromAppPath(input: string, ctx: LinkContext): string | null {
  const path = input.split("#")[0]?.split("?")[0] ?? "";
  if (path === "/") return "/";
  if (path === "/push" && ctx.pushHook) return pushHookRoute(input.split("#")[0]?.split("?")[1] ?? "");
  const page = pageRoute(path);
  if (page !== null) return page;
  const match = APP_PATH.exec(path);
  return match === null ? null : eventRoute(match[1] as string);
}

/**
 * The link a member shares for an event. On a build with a link host it is `https://go.<host>/e/<id>`, which opens the app where it
 * is installed and the public event page where it is not. Without one it is the public page the server named (`event.url`).
 */
export function eventShareUrl(eventId: string, linkHost: string | null, serverUrl: string): string {
  return linkHost === null || !EVENT_ID_ONLY.test(eventId) ? serverUrl : `https://${linkHost}/e/${eventId}`;
}

/**
 * The same link as an invite with a name on it. It opens in the browser on every phone, never in the app, because the page is where the
 * invite is. The names are after the `#`, which is never sent to our server.
 */
export function inviteUrl(eventLink: string, to: string, from: string | null): string {
  return eventLink.replace("/e/", "/i/") + inviteFragment(to, from);
}

/** The link a member shares for an edition or a place, by the same rule. */
function pageShareUrl(page: "picks" | "places", slug: string, linkHost: string | null, serverUrl: string): string {
  return linkHost === null || !SLUG_ONLY.test(slug) ? serverUrl : `https://${linkHost}/${page}/${slug}`;
}

export const picksShareUrl = (slug: string, linkHost: string | null, serverUrl: string) => pageShareUrl("picks", slug, linkHost, serverUrl);
export const placeShareUrl = (slug: string, linkHost: string | null, serverUrl: string) =>
  pageShareUrl("places", slug, linkHost, serverUrl);

/** The app route for a link the system opened, or "/" for anything not on the list. */
export function resolveSystemPath(input: string, ctx: LinkContext): string {
  const link = input.trim();
  if (link === "" || link.length > MAX_LINK_LENGTH) return "/";
  const prefix = `${ctx.scheme.toLowerCase()}://`;
  if (link.toLowerCase().startsWith(prefix)) return fromScheme(link, link.slice(prefix.length), ctx) ?? "/";
  if (link.startsWith("/") && !link.startsWith("//")) return fromAppPath(link, ctx) ?? "/";
  return fromWeb(link, ctx) ?? "/";
}
