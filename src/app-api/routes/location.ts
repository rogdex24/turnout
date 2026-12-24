import { type LocationResponse, locationEmptySchema, locationRequestSchema } from "@turnout/contract/app/location";
import { forgetLocation, setLocation } from "../../social/stats.js";
import { authed } from "../auth.js";
import type { RequestContext, Route } from "../context.js";
import { ok, parseBody, parseEmptyBody, parseQuery } from "../http.js";
import { enforce } from "../rateLimit.js";

/** The caller's id, once the query is empty and the limit has room. */
function caller({ app, member, now, url }: RequestContext): string {
  const { member: row } = authed(member);
  parseQuery(url, locationEmptySchema);
  enforce(app.db, app.config.otpPepper, "location", row.id, app.config.tunables.rate.locationPerMemberHour, now);
  return row.id;
}

/** Where the member's phone is now (`@turnout/contract/app/location`). Only the latest is kept, and no route reads it back. */
export const locationRoutes: Route[] = [
  {
    method: "PUT",
    pattern: "/me/location",
    auth: "member",
    handler: async (context) => {
      const memberId = caller(context);
      const input = await parseBody(context.request, locationRequestSchema);
      return ok({ area: setLocation(context.app.db, memberId, input, context.now) } satisfies LocationResponse);
    },
  },
  {
    method: "DELETE",
    pattern: "/me/location",
    auth: "member",
    handler: async (context) => {
      const memberId = caller(context);
      await parseEmptyBody(context.request, locationEmptySchema);
      forgetLocation(context.app.db, memberId);
      return new Response(null, { status: 204 });
    },
  },
];
