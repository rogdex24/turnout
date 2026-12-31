import type { Database } from "bun:sqlite";
import { timingSafeEqual } from "node:crypto";
import type { FetchLike } from "../utils/http.js";
import {
  addReelAction,
  banAction,
  callOffEventAction,
  confirmFindUsAction,
  createManualEventAction,
  createMute,
  createOrganiserAction,
  createSeriesAction,
  deleteMute,
  eraseAction,
  findAccountByPhone,
  getAccount,
  getEvent,
  getHostNumbers,
  getNumbers,
  getRun,
  getSearches,
  HttpError,
  liftBanAction,
  listAdminReels,
  listAdminReviews,
  listComingAlone,
  listEvents,
  listFailedNotices,
  listMutes,
  listOrganisers,
  listRsvps,
  listRuns,
  listSources,
  moderateReviewAction,
  passRsvpsAction,
  reinstateAction,
  replyToReviewAction,
  setEventHostAction,
  suspendAction,
  undoCallOffAction,
  unpublishReelAction,
  updateManualEventAction,
  updateOrganiserAction,
  updateSeriesAction,
} from "./api.js";
import { deletePlaceAction, listPlaces, placePhoto, publishPlaceAction, savePlaceAction, unpublishPlaceAction } from "./cityPlaces.js";
import {
  createEditionAction,
  deleteEditionAction,
  listEditions,
  publishEditionAction,
  saveEditionAction,
  unpublishEditionAction,
} from "./editions.js";
import type { AdminFiles } from "./files.js";
import {
  addAccountsAction,
  addPostAction,
  approvePostAction,
  finishPostAction,
  followAdHostAction,
  listAccounts,
  listAdHosts,
  listPosts,
  readAccountAction,
  rejectAdHostAction,
  rejectPostAction,
  removeAccountAction,
  reopenPostAction,
} from "./posts.js";
import type { StartRun } from "./runs.js";

const LOOPBACK = /^(localhost|127(\.\d{1,3}){3}|\[?::1\]?)$/i;

export const isLoopback = (host: string): boolean => LOOPBACK.test(host);

export interface Bind {
  host: string;
  token?: string;
}

/**
 * Where the panel may listen. Loopback unless ADMIN_HOST says otherwise, and a
 * non-loopback host is refused without ADMIN_TOKEN: the panel can start syncs
 * and edit mute rules, so it never listens on a network unauthenticated.
 */
export function resolveBind(env: Record<string, string | undefined>): Bind {
  const host = env.ADMIN_HOST?.trim() || "127.0.0.1";
  const token = env.ADMIN_TOKEN || undefined;
  if (!isLoopback(host) && !token) {
    throw new Error(`ADMIN_HOST=${host} is not a loopback address; set ADMIN_TOKEN to expose the admin panel.`);
  }
  return { host, token };
}

export interface AdminContext {
  /** Read-only handle: every GET. */
  read: Database;
  /** The only handle that writes: mute rules, hosts and series (catalog/organiser.ts), events added by hand, the posts to review, the Instagram accounts we read and the hosts found in ads (posts.ts), editions (editions.ts), places (cityPlaces.ts), and through social/operator.ts the accounts, the ban list, reels and calling an event off. */
  write: Database;
  startRun: StartRun;
  agentRunsDir: string;
  /** The stored photos, deleted when an account is erased or banned. Null when the admin has none. */
  files?: AdminFiles | null;
  /** The same BAN_PEPPER as the app. Without it the ban and lift routes answer 503: a number hashed with another pepper would never match. */
  banPepper?: string | null;
  /** Our own accounts (`STATS_EXCLUDED_MEMBERS`, the app's value), left out of the numbers. */
  excludedMembers?: readonly string[];
  /** The key for reading Instagram (`TREG_TOKEN`). Without it a read answers 503. */
  tregToken?: string | null;
  /** The public site's address (`SITE_URL`), for the texts about the picks. */
  site?: string | null;
  /** Injected so tests never leave the machine. */
  fetch?: FetchLike;
  now?: () => Date;
  /** When set, every request must carry `Authorization: Bearer <token>`. */
  token?: string;
}

const json = (body: unknown, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } });

/** Constant-time compare, so a wrong token leaks nothing about a right one. */
function tokenMatches(request: Request, token: string): boolean {
  const given = Buffer.from(request.headers.get("authorization") ?? "");
  const wanted = Buffer.from(`Bearer ${token}`);
  return given.length === wanted.length && timingSafeEqual(given, wanted);
}

/** Returns a rejection, or null when the request may proceed. */
export function guard(request: Request, token?: string): Response | null {
  if (token && !tokenMatches(request, token)) {
    return new Response("Unauthorized", { status: 401, headers: { "www-authenticate": "Bearer" } });
  }
  // A page on another origin can make the browser send a request to localhost.
  // Its Host header would be the attacker's name after DNS rebinding, so only
  // accept the loopback names while no token is protecting the panel.
  if (!token && !isLoopback(new URL(request.url).hostname)) return new Response("Forbidden", { status: 403 });
  // A write must come from the panel's own page. A cross-site form or no-cors fetch needs no preflight and may carry no body at all
  // (approve has none), so reading the body is no defence: the browser names the origin of every such request instead.
  if (!token && request.method !== "GET" && request.method !== "HEAD" && !fromOwnPage(request))
    return new Response("Forbidden", { status: 403 });
  return null;
}

/** False when the browser says the request began on another site. A client that sends neither header (curl, a script) is not a browser page. */
function fromOwnPage(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null && site !== "same-origin" && site !== "none") return false;
  const origin = request.headers.get("origin");
  return origin === null || (URL.canParse(origin) && new URL(origin).host === new URL(request.url).host);
}

async function readJson(request: Request): Promise<unknown> {
  // Requiring JSON forces a CORS preflight on cross-origin POSTs, which this server never answers.
  if (!request.headers.get("content-type")?.toLowerCase().startsWith("application/json")) {
    throw new HttpError(415, "send application/json");
  }
  try {
    return await request.json();
  } catch {
    throw new HttpError(400, "body is not valid JSON");
  }
}

const noContent = () => new Response(null, { status: 204 });

type Handler = (ctx: AdminContext, request: Request, url: URL, params: [string, ...string[]]) => Response | Promise<Response>;

const ROUTES: [method: string, pattern: RegExp, handler: Handler][] = [
  ["GET", /^\/api\/sources$/, (c) => json({ sources: listSources(c.read) })],
  ["GET", /^\/api\/runs$/, (c, _r, url) => json(listRuns(c.read, url.searchParams))],
  ["GET", /^\/api\/runs\/([^/]+)$/, (c, _r, _u, [id]) => json(getRun(c.read, id, c.agentRunsDir))],
  ["POST", /^\/api\/runs$/, async (c, r) => json(c.startRun(await readJson(r)), 202)],
  ["GET", /^\/api\/events$/, (c, _r, url) => json(listEvents(c.read, url.searchParams))],
  ["GET", /^\/api\/events\/([^/]+)$/, (c, _r, _u, [id]) => json(getEvent(c.read, id, clock(c)()))],
  ["PUT", /^\/api\/events\/([^/]+)\/host$/, async (c, r, _u, [id]) => json(setEventHostAction(c.write, id, await readJson(r), clock(c)()))],
  ["POST", /^\/api\/events$/, async (c, r) => json(createManualEventAction(c.write, await readJson(r), clock(c)()), 201)],
  ["PUT", /^\/api\/events\/([^/]+)$/, async (c, r, _u, [id]) => json(updateManualEventAction(c.write, id, await readJson(r), clock(c)()))],
  ["GET", /^\/api\/posts$/, (c) => json(listPosts(c.read, clock(c)()))],
  ["POST", /^\/api\/posts$/, async (c, r) => json(addPostAction(c.write, await readJson(r), clock(c)()), 201)],
  [
    "POST",
    /^\/api\/posts\/([^/]+)\/approve$/,
    async (c, r, _u, [id]) => json(approvePostAction(c.write, id, await readJson(r), clock(c)()), 201),
  ],
  ["POST", /^\/api\/posts\/([^/]+)\/done$/, (c, _r, _u, [id]) => json(finishPostAction(c.write, id, clock(c)()))],
  ["POST", /^\/api\/posts\/([^/]+)\/reject$/, (c, _r, _u, [id]) => json(rejectPostAction(c.write, id, clock(c)()))],
  ["POST", /^\/api\/posts\/([^/]+)\/reopen$/, (c, _r, _u, [id]) => json(reopenPostAction(c.write, id, clock(c)()))],
  ["GET", /^\/api\/instagram-accounts$/, (c) => json(listAccounts(c.read, clock(c)()))],
  ["POST", /^\/api\/instagram-accounts$/, async (c, r) => json(addAccountsAction(c.write, await readJson(r), clock(c)()), 201)],
  [
    "POST",
    /^\/api\/instagram-accounts\/([^/]+)\/read$/,
    async (c, _r, _u, [name]) =>
      json(await readAccountAction({ db: c.write, token: c.tregToken, fetch: c.fetch ?? fetch, now: clock(c) }, name)),
  ],
  [
    "DELETE",
    /^\/api\/instagram-accounts\/([^/]+)$/,
    (c, _r, _u, [name]) => {
      removeAccountAction(c.write, name);
      return noContent();
    },
  ],
  ["GET", /^\/api\/ad-hosts$/, (c) => json(listAdHosts(c.read))],
  [
    "POST",
    /^\/api\/ad-hosts\/([^/]+)\/follow$/,
    async (c, r, _u, [id]) => json(followAdHostAction(c.write, id, await readJson(r), clock(c)())),
  ],
  ["POST", /^\/api\/ad-hosts\/([^/]+)\/reject$/, (c, _r, _u, [id]) => json(rejectAdHostAction(c.write, id, clock(c)()))],
  ["POST", /^\/api\/ad-hosts\/([^/]+)\/restore$/, (c, _r, _u, [id]) => json(rejectAdHostAction(c.write, id, null))],
  ["GET", /^\/api\/organisers$/, (c) => json(listOrganisers(c.read, clock(c)()))],
  ["POST", /^\/api\/organisers$/, async (c, r) => json(createOrganiserAction(c.write, await readJson(r), clock(c)()), 201)],
  [
    "PUT",
    /^\/api\/organisers\/([^/]+)$/,
    async (c, r, _u, [id]) => json(updateOrganiserAction(c.write, id, await readJson(r), clock(c)())),
  ],
  ["POST", /^\/api\/organisers\/([^/]+)\/find-us-checked$/, (c, _r, _u, [id]) => json(confirmFindUsAction(c.write, id, clock(c)()))],
  ["POST", /^\/api\/series$/, async (c, r) => json(createSeriesAction(c.write, await readJson(r), clock(c)()), 201)],
  ["PUT", /^\/api\/series\/([^/]+)$/, async (c, r, _u, [id]) => json(updateSeriesAction(c.write, id, await readJson(r), clock(c)()))],
  ["GET", /^\/api\/editions$/, (c) => json(listEditions(c.read, clock(c)(), c.site))],
  ["POST", /^\/api\/editions$/, async (c, r) => json(createEditionAction(c.write, await readJson(r), clock(c)()), 201)],
  ["PUT", /^\/api\/editions\/([^/]+)$/, async (c, r, _u, [id]) => json(saveEditionAction(c.write, id, await readJson(r), clock(c)()))],
  ["POST", /^\/api\/editions\/([^/]+)\/publish$/, (c, _r, _u, [id]) => json(publishEditionAction(c.write, id, clock(c)()))],
  ["POST", /^\/api\/editions\/([^/]+)\/unpublish$/, (c, _r, _u, [id]) => json(unpublishEditionAction(c.write, id, clock(c)()))],
  [
    "DELETE",
    /^\/api\/editions\/([^/]+)$/,
    (c, _r, _u, [id]) => {
      deleteEditionAction(c.write, id, clock(c)());
      return noContent();
    },
  ],
  ["GET", /^\/api\/places$/, (c) => json(listPlaces(c.read, clock(c)()))],
  ["GET", /^\/api\/places\/([^/]+)\/photo$/, (c, _r, _u, [id]) => placePhoto(c.read, c.files ?? null, id)],
  ["PUT", /^\/api\/places\/([^/]+)$/, async (c, r, _u, [id]) => json(savePlaceAction(c.write, id, await readJson(r), clock(c)()))],
  ["POST", /^\/api\/places\/([^/]+)\/publish$/, (c, _r, _u, [id]) => json(publishPlaceAction(c.write, id, clock(c)()))],
  ["POST", /^\/api\/places\/([^/]+)\/unpublish$/, (c, _r, _u, [id]) => json(unpublishPlaceAction(c.write, id, clock(c)()))],
  [
    "DELETE",
    /^\/api\/places\/([^/]+)$/,
    async (c, _r, _u, [id]) => {
      await deletePlaceAction(c.write, c.files ?? null, id, clock(c)());
      return noContent();
    },
  ],
  ["GET", /^\/api\/mutes$/, (c) => json(listMutes(c.read, clock(c)()))],
  ["POST", /^\/api\/mutes$/, async (c, r) => json(createMute(c.write, await readJson(r), clock(c)()), 201)],
  [
    "DELETE",
    /^\/api\/mutes\/([^/]+)$/,
    (c, _r, _u, [id]) => {
      deleteMute(c.write, id);
      return noContent();
    },
  ],
  ["POST", /^\/api\/accounts\/find$/, async (c, r) => json(findAccountByPhone(c.read, await readJson(r)))],
  ["GET", /^\/api\/accounts\/([^/]+)$/, (c, _r, _u, [id]) => json(getAccount(c.read, id))],
  ["POST", /^\/api\/accounts\/([^/]+)\/suspend$/, (c, _r, _u, [id]) => json(suspendAction(c.write, id, clock(c)()))],
  ["POST", /^\/api\/accounts\/([^/]+)\/reinstate$/, (c, _r, _u, [id]) => json(reinstateAction(c.write, c.banPepper, id, clock(c)()))],
  [
    "POST",
    /^\/api\/accounts\/([^/]+)\/erase$/,
    async (c, _r, _u, [id]) => json(await eraseAction(c.write, c.files ?? null, id, clock(c)())),
  ],
  [
    "POST",
    /^\/api\/accounts\/([^/]+)\/ban$/,
    async (c, _r, _u, [id]) => json(await banAction(c.write, c.banPepper, c.files ?? null, id, clock(c)())),
  ],
  ["POST", /^\/api\/bans\/lift$/, async (c, r) => json(liftBanAction(c.write, c.banPepper, await readJson(r), clock(c)()))],
  ["GET", /^\/api\/notices$/, (c, _r, url) => json(listFailedNotices(c.read, url.searchParams))],
  ["GET", /^\/api\/coming-alone$/, (c) => json(listComingAlone(c.read, clock(c)()))],
  ["POST", /^\/api\/events\/([^/]+)\/call-off$/, (c, _r, _u, [id]) => json(callOffEventAction(c.write, id, clock(c)()))],
  ["POST", /^\/api\/events\/([^/]+)\/call-off-undo$/, (c, _r, _u, [id]) => json(undoCallOffAction(c.write, id, clock(c)()))],
  ["GET", /^\/api\/rsvps$/, (c) => json(listRsvps(c.read, clock(c)()))],
  ["POST", /^\/api\/rsvps\/([^/]+)\/pass$/, (c, _r, _u, [id]) => json(passRsvpsAction(c.write, id, clock(c)()))],
  ["GET", /^\/api\/numbers$/, (c, _r, url) => json(getNumbers(c.read, url.searchParams, clock(c)(), c.excludedMembers ?? []))],
  [
    "GET",
    /^\/api\/numbers\/([^/]+)$/,
    (c, _r, url, [id]) => json(getHostNumbers(c.read, id, url.searchParams, clock(c)(), c.excludedMembers ?? [])),
  ],
  ["GET", /^\/api\/searches$/, (c, _r, url) => json(getSearches(c.read, url.searchParams, clock(c)()))],
  ["GET", /^\/api\/reels$/, (c) => json(listAdminReels(c.read, clock(c)()))],
  ["POST", /^\/api\/reels$/, async (c, r) => json(addReelAction(c.write, await readJson(r), clock(c)()), 201)],
  ["POST", /^\/api\/reels\/([^/]+)\/unpublish$/, (c, _r, _u, [id]) => json(unpublishReelAction(c.write, id, clock(c)()))],
  ["GET", /^\/api\/reviews$/, (c, _r, url) => json(listAdminReviews(c.read, url.searchParams))],
  [
    "POST",
    /^\/api\/reviews\/([^/]+)\/(hide|remove|restore)$/,
    (c, _r, _u, [id, verb]) => json(moderateReviewAction(c.write, id, verb ?? "", clock(c)())),
  ],
  [
    "POST",
    /^\/api\/reviews\/([^/]+)\/reply$/,
    async (c, r, _u, [id]) => json(replyToReviewAction(c.write, id, await readJson(r), clock(c)())),
  ],
];

const clock = (ctx: AdminContext): (() => Date) => ctx.now ?? (() => new Date());

export async function apiResponse(ctx: AdminContext, request: Request): Promise<Response> {
  const url = new URL(request.url);
  const pathname = url.pathname.replace(/\/+$/, "") || "/";
  const denied = guard(request, ctx.token);
  if (denied) return denied;

  let pathMatched = false;
  try {
    for (const [method, pattern, handler] of ROUTES) {
      const match = pattern.exec(pathname);
      if (!match) continue;
      pathMatched = true;
      if (method !== request.method) continue;
      // Every pattern that destructures params has a mandatory capture group.
      return await handler(ctx, request, url, match.slice(1).map(decodeURIComponent) as [string, ...string[]]);
    }
  } catch (error) {
    if (error instanceof HttpError) return json({ error: error.message }, error.status);
    console.error("admin api error:", error);
    return json({ error: "internal error" }, 500);
  }
  return pathMatched ? json({ error: "method not allowed" }, 405) : json({ error: "not found" }, 404);
}
