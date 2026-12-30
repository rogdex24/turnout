import { searchLogSchema } from "@turnout/contract/app/stats";
import { isbot } from "isbot";
import { recordSearch, recordSiteView } from "../social/stats.js";
import { BUSY_TIMEOUT_MS } from "../utils/openDb.js";
import type { AppContext } from "./context.js";
import { AppError } from "./errors.js";
import { clientIp, describeFailure, errorResponse, parseBody, sqliteCode } from "./http.js";
import { consumeAll, enforce, rateKey } from "./rateLimit.js";

/** The site's map posts what was typed in its search box here. Served beside the site, on the app API's writable handle. */
export const SEARCH_LOG_PATH = "/api/search-log";
const MAX_SEARCH_LOG_BYTES = 1024;
/** How long a count waits for another writer. The whole server waits with it, so far less than other writes do. */
const COUNT_TIMEOUT_MS = 100;

/** Runs `write`, which must not be async, with that short wait. */
function briefly(app: AppContext, write: () => void): void {
  app.db.exec(`PRAGMA busy_timeout = ${COUNT_TIMEOUT_MS}`);
  try {
    write();
  } finally {
    app.db.exec(`PRAGMA busy_timeout = ${BUSY_TIMEOUT_MS}`);
  }
}

/** Whether a person's browser made this request: it names itself, is not a known bot, and is not loading a page ahead of a click. */
export function isPerson(request: Request): boolean {
  const userAgent = request.headers.get("user-agent");
  if (!userAgent || isbot(userAgent)) return false;
  return !["sec-purpose", "purpose"].some((name) => request.headers.get(name)?.toLowerCase().includes("prefetch"));
}

/**
 * Whether a person opened this address themselves. Another site can load it as an image, with fetch or in a frame nobody sees, in
 * its readers' browsers, and the `Sec-Fetch-` headers tell those apart. A browser too old to send them is taken at its word.
 */
export function isVisit(request: Request): boolean {
  const is = (header: string, value: string) => (request.headers.get(header) ?? value) === value;
  return request.method === "GET" && is("sec-fetch-mode", "navigate") && is("sec-fetch-dest", "document") && isPerson(request);
}

export const visitorIp = (app: AppContext, request: Request, peerIp: string | null): string =>
  clientIp(request, app.config.trustProxyHeader, peerIp, app.config.trustedProxies);

/** Counting that fails is a wrong number nobody sees, so it goes to the log and to the operator (once an hour). */
function reportFailure(app: AppContext, method: string, route: string, error: unknown): void {
  const name = error instanceof Error ? error.name : "unknown";
  const code = sqliteCode(error);
  app.log({ at: app.now().toISOString(), method, route, status: 500, ms: 0, error: name, code });
  // The alert writes to the same database before its first await.
  briefly(app, () => void app.alerts.notify(`site_stats ${route}`, `counting failed with ${describeFailure(name, code)}`));
}

/** The address the daily limit counts by. One IPv6 customer has a whole /64 to pick addresses from, so that is one. */
export function limitAddress(ip: string): string {
  if (!ip.includes(":") || ip.includes(".")) return ip;
  const [head, tail] = ip.split("::").map((side) => side.split(":").filter(Boolean)) as [string[], string[]?];
  const groups = tail === undefined ? head : [...head, ...Array<string>(8 - head.length - tail.length).fill("0"), ...tail];
  return groups.slice(0, 4).join(":");
}

/**
 * Runs `write`, unless this address has used up its counts of `target` for the day. Never throws and never holds the server up:
 * the page or link the person asked for is worth more than its count.
 */
export function countVisit(
  app: AppContext,
  request: Request,
  peerIp: string | null,
  route: "site-view" | "go",
  target: string,
  write: (ip: string) => void,
): void {
  try {
    const ip = visitorIp(app, request, peerIp);
    const key = rateKey(app.config.otpPepper, route, `${limitAddress(ip)}|${target}`);
    const rule = app.config.tunables.rate.siteCountPerIpTargetDay;
    briefly(app, () => {
      if (consumeAll(app.db, [{ name: route, key, rule }], app.now()).ok) write(ip);
    });
  } catch (error) {
    reportFailure(app, request.method, route, error);
  }
}

/** Counts an event or host page the site served to a person. */
export function countSiteView(app: AppContext, request: Request, peerIp: string | null, kind: "event" | "host", id: string): void {
  if (!isVisit(request)) return;
  countVisit(app, request, peerIp, "site-view", `${kind}|${id}`, (ip) =>
    recordSiteView(app.db, kind, id, { ip, userAgent: request.headers.get("user-agent") ?? "" }, app.now()),
  );
}

/** Whether our own page sent this. A browser too old for `Sec-Fetch-Site` still sends `Origin` on a POST. */
export function sameOrigin(request: Request): boolean {
  const site = request.headers.get("sec-fetch-site");
  if (site !== null) return site === "same-origin";
  const origin = request.headers.get("origin");
  // Hosts only: the proxy ends TLS, so the page is https and this request is http.
  return origin !== null && URL.canParse(origin) && new URL(origin).host === new URL(request.url).host;
}

/** POST /api/search-log: one search typed on the map (`searchLogSchema`), sent again with the same id as it changes. Answers 204. */
export async function searchLogResponse(app: AppContext, request: Request, peerIp: string | null): Promise<Response> {
  try {
    if (request.method !== "POST") throw new AppError(405, "method_not_allowed", "method not allowed", { allow: "POST" });
    if (!sameOrigin(request)) throw new AppError(403, "forbidden", "only the site sends searches");
    if (isPerson(request)) {
      const limit = app.config.tunables.rate.searchLogPerIpMinute;
      briefly(app, () => enforce(app.db, app.config.otpPepper, "search-log:ip", visitorIp(app, request, peerIp), limit, app.now()));
      const search = await parseBody(request, searchLogSchema, MAX_SEARCH_LOG_BYTES);
      briefly(app, () => recordSearch(app.db, search, "map", null, app.now()));
    }
    return new Response(null, { status: 204 });
  } catch (error) {
    if (error instanceof AppError) return errorResponse(error);
    reportFailure(app, request.method, "search-log", error);
    return errorResponse(new AppError(500, "server_error", "something went wrong"));
  }
}
