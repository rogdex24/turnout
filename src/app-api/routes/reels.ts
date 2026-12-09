import { type ReelFeedResponse, reelFeedQuerySchema } from "@turnout/contract/app/reels";
import { listReels, setReelSaved } from "../../social/reels.js";
import { authed } from "../auth.js";
import type { RequestContext, Route } from "../context.js";
import { notFound } from "../errors.js";
import { ok, parseQuery } from "../http.js";

const save =
  (saved: boolean) =>
  ({ app, params, member, now }: RequestContext): Response => {
    const { member: row } = authed(member);
    if (!setReelSaved(app.db, row.id, params.reelId as string, saved, now)) throw notFound();
    return new Response(null, { status: 204 });
  };

export const reelRoutes: Route[] = [
  {
    method: "GET",
    pattern: "/reels",
    auth: "member",
    handler: ({ app, url, member, now }) => {
      const { member: row } = authed(member);
      const query = parseQuery(url, reelFeedQuerySchema);
      return ok(listReels(app.db, row.id, query.after, now) satisfies ReelFeedResponse);
    },
  },
  { method: "PUT", pattern: "/reels/:reelId/save", auth: "member", handler: save(true) },
  { method: "DELETE", pattern: "/reels/:reelId/save", auth: "member", handler: save(false) },
];
