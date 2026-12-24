import { getMember } from "../social/members.js";
import { getSession, markSessionUsed } from "../social/sessions.js";
import type { AuthedMember, RequestContext } from "./context.js";
import { AppError, unauthorized } from "./errors.js";
import { type AccessClaims, verifyAccessToken } from "./tokens.js";

/** The database half of `requireMember`. Synchronous, so nothing can happen between it and a write that follows it. */
function stillAllowed(
  { app, now, allowSuspended }: Pick<RequestContext, "app" | "now" | "allowSuspended">,
  claims: AccessClaims,
): AuthedMember {
  const session = getSession(app.db, claims.sessionId);
  if (session === null || session.member_id !== claims.memberId) throw unauthorized();
  const member = getMember(app.db, claims.memberId);
  if (member === null || member.deleted_at !== null || member.state === "banned" || member.state === "deleted") throw unauthorized();
  // A suspension signs the member out everywhere, so their next call with the token they hold is told why (403) and not just 401.
  if (member.state === "suspended") {
    if (!allowSuspended) throw new AppError(403, "account_suspended", "this account is suspended");
    return { member, sessionId: session.id };
  }
  if (session.revoked_at !== null) throw unauthorized();
  if (session.used_at === null) markSessionUsed(app.db, session.id, now);
  return { member, sessionId: session.id };
}

/**
 * Runs before every member route. The token must be a good access token, its session must still be open and belong to the
 * member, and the member must be allowed in: banned and deleted get 401, suspended get 403 even if the session was revoked by the suspension, stopped is fine (they may still
 * sign in and see their data). Checked on every request, so a ban or a sign-out takes effect at once, not when the token expires.
 * A route that sets `allowSuspended` (the member's own deletion) lets a suspended member through, and for them the revoked session
 * does not count: the token is still good, so they can erase their account for as long as it lasts.
 */
export async function requireMember(context: Pick<RequestContext, "app" | "request" | "now" | "allowSuspended">): Promise<AuthedMember> {
  const header = context.request.headers.get("authorization");
  const match = header === null ? null : /^Bearer ([A-Za-z0-9._-]{20,4000})$/.exec(header);
  if (match === null) throw unauthorized();
  const claims = await verifyAccessToken(context.app.config, match[1] as string, context.now);
  if (claims === null) throw unauthorized();
  return stillAllowed(context, claims);
}

/**
 * The member an `auth: "member"` route runs for, read again now. The account can be erased or signed out while a route waits (for the
 * body, a picture, the file store), so a handler calls this after its last `await` and writes in the same step.
 * shortcut: the admin is another process and can erase the member in the millisecond between this check and the write; share one
 * immediate transaction if a row is ever left behind.
 */
export function authed(context: Pick<RequestContext, "app" | "now" | "allowSuspended" | "member">): AuthedMember {
  // The pipeline sets the member before the handler, so null here means a route was wired wrong.
  if (context.member === null) throw unauthorized();
  return stillAllowed(context, { memberId: context.member.member.id, sessionId: context.member.sessionId });
}
