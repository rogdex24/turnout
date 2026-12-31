import { statsQuerySchema, statsRequestSchema } from "@turnout/contract/app/stats";
import { recordMemberStats } from "../../social/stats.js";
import { authed } from "../auth.js";
import type { Route } from "../context.js";
import { parseBody, parseQuery } from "../http.js";
import { consumeAll, enforce, markOnce, rateKey } from "../rateLimit.js";

/** A full batch (100 views and 20 searches in an Indian script) is about 21 KB, over the usual JSON limit. */
const MAX_STATS_BYTES = 32 * 1024;
/** How long a batch is known by its id, so the same one sent again is not counted twice. */
const BATCH_KNOWN_SECONDS = 7 * 24 * 60 * 60;

export const statsRoutes: Route[] = [
  {
    method: "POST",
    pattern: "/stats",
    auth: "member",
    handler: async (context) => {
      const { app } = context;
      const { tunables } = app.config;
      parseQuery(context.url, statsQuerySchema);
      enforce(app.db, app.config.otpPepper, "stats", authed(context).member.id, tunables.rate.statsPerMemberMinute, context.now);
      const batch = await parseBody(context.request, statsRequestSchema, MAX_STATS_BYTES);
      // Read after the body: a slow batch counts on the day it arrived, not on a day whose salt is gone.
      const now = app.now();
      const { member: row } = authed(context);
      if (app.config.statsExcludedMembers.includes(row.id)) return new Response(null, { status: 204 });
      // One transaction, so a batch that could not be written is not marked and counts when it comes again.
      app.db
        .transaction(() => {
          const key = rateKey(app.config.otpPepper, "stats-batch", `${row.id}:${batch.id}`);
          if (!markOnce(app.db, key, now, BATCH_KNOWN_SECONDS)) return;
          const day = {
            name: "searches",
            key: rateKey(app.config.otpPepper, "searches", row.id),
            rule: tunables.rate.searchesPerMemberDay,
          };
          // What is over the day's limit is dropped and not told, like a view over its own.
          const searches = batch.searches.filter(() => consumeAll(app.db, [day], now).ok);
          recordMemberStats(app.db, row.id, { views: batch.views, searches }, now, tunables);
        })
        .immediate();
      return new Response(null, { status: 204 });
    },
  },
];
