import { type ReelFeedResponse, reelFeedQuerySchema, reelSaveRequestSchema } from "@turnout/contract/app/reels";
import { listReels, setReelSaved } from "../../social/reels.js";
import { authed } from "../auth.js";
import type { RequestContext, Route } from "../context.js";
import { notFound } from "../errors.js";
import { ok, parseEmptyBody, parseQuery } from "../http.js";

const save =
  (saved: boolean) =>
  async (context: RequestContext): Promise<Response> => {
    parseQuery(context.url, reelSaveRequestSchema);
    await parseEmptyBody(context.request, reelSaveRequestSchema);
    const { member: row } = authed(context);
    if (!setReelSaved(context.app.db, row.id, context.params.reelId as string, saved, context.now)) throw notFound();
    return new Response(null, { status: 204 });
  };

export const reelRoutes: Route[] = [
  {
    method: "GET",
    pattern: "/reels",
    auth: "member",
    handler: (context) => {
      const query = parseQuery(context.url, reelFeedQuerySchema);
      return ok(listReels(context.app.db, authed(context).member.id, query.after, context.now) satisfies ReelFeedResponse);
    },
  },
  { method: "PUT", pattern: "/reels/:reelId/save", auth: "member", handler: save(true) },
  { method: "DELETE", pattern: "/reels/:reelId/save", auth: "member", handler: save(false) },
];
