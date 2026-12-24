import { refCodeSchema } from "@turnout/contract/app/activity";
import { withReferral } from "@turnout/contract/referral";
import { bookingLink, recordClick } from "../social/activity.js";
import type { AppContext } from "./context.js";
import { countVisit, isVisit } from "./siteStats.js";

/** The public site's booking links go through here. Served beside the site, on the app API's writable handle. */
export const OUTBOUND_PREFIX = "/go/";

const ANON_COOKIE = "turnout_anon";
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

/** The random visitor id from our own cookie, when it is one we could have set. */
function anonFromCookie(header: string | null): string | null {
  for (const part of header?.split(";") ?? []) {
    const [name, value] = part.trim().split("=");
    if (name === ANON_COOKIE && value !== undefined && UUID.test(value)) return value;
  }
  return null;
}

/**
 * GET /go/:eventId[?ref=code]: counts one opened booking link, then 302s to the event's booking link, marked as coming from us. The visitor gets a random id
 * in a cookie scoped to /go, so repeat clicks can be told apart without knowing who anyone is. A ref code that is not one we
 * could have issued is dropped. An event that is not listed or has no web link is a 404 and nothing is recorded. What is not a
 * visit (`isVisit`: a bot, a prefetch, a HEAD, another site's image or frame) gets the redirect with no click and no cookie: clicks
 * are what a host pays for. An address past its daily limit, and a click that cannot be written, still get the redirect. The link
 * says it came from us.
 */
export function outboundRedirect(app: AppContext, request: Request, peerIp: string | null): Response {
  const url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  let eventId: string;
  try {
    eventId = decodeURIComponent(url.pathname.slice(OUTBOUND_PREFIX.length).replace(/\/+$/, ""));
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const target = bookingLink(app.db, eventId);
  if (target === null) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const ref = refCodeSchema.safeParse(url.searchParams.get("ref"));
  const known = anonFromCookie(request.headers.get("cookie"));
  const anonId = known ?? crypto.randomUUID();
  const counted = isVisit(request);
  if (counted) {
    const click = { eventId, channel: "web", memberId: null, anonId, refCode: ref.success ? ref.data : null, now: app.now() } as const;
    countVisit(app, request, peerIp, "go", eventId, () => recordClick(app.db, click, app.config.tunables));
  }
  const headers: Record<string, string> = { location: new URL(withReferral(target)).href, "cache-control": "no-store" };
  if (counted && known === null)
    headers["set-cookie"] = `${ANON_COOKIE}=${anonId}; Path=/go; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
  return new Response(null, { status: 302, headers });
}
