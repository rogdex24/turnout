import { refCodeSchema } from "@turnout/contract/app/activity";
import { withReferral } from "@turnout/contract/referral";
import { recordClick } from "../social/activity.js";
import type { AppContext } from "./context.js";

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
 * could have issued is dropped. An event that is not listed or has no web link is a 404 and nothing is recorded.
 */
export function outboundRedirect(app: AppContext, request: Request): Response {
  const url = new URL(request.url);
  if (request.method !== "GET" && request.method !== "HEAD") return new Response(null, { status: 405, headers: { allow: "GET, HEAD" } });
  let eventId: string;
  try {
    eventId = decodeURIComponent(url.pathname.slice(OUTBOUND_PREFIX.length).replace(/\/+$/, ""));
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  const ref = refCodeSchema.safeParse(url.searchParams.get("ref"));
  const known = anonFromCookie(request.headers.get("cookie"));
  const anonId = known ?? crypto.randomUUID();
  const target = recordClick(app.db, {
    eventId,
    channel: "web",
    memberId: null,
    anonId,
    refCode: ref.success ? ref.data : null,
    now: app.now(),
  });
  if (target === null) return new Response("Not found", { status: 404, headers: { "cache-control": "no-store" } });
  const headers: Record<string, string> = { location: new URL(withReferral(target)).href, "cache-control": "no-store" };
  if (known === null) headers["set-cookie"] = `${ANON_COOKIE}=${anonId}; Path=/go; Max-Age=31536000; HttpOnly; Secure; SameSite=Lax`;
  return new Response(null, { status: 302, headers });
}
