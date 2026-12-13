import { type GoingAloneResponse, goingAloneEmptySchema, goingAloneRequestSchema } from "@turnout/contract/app/goingAlone";
import { clearGoingAlone, myGoingAlone, setGoingAlone } from "../../social/goingAlone.js";
import { authed } from "../auth.js";
import type { Route } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { ok, parseBody, parseEmptyBody, parseQuery } from "../http.js";

const noContent = () => new Response(null, { status: 204 });

/** "I'm going alone" on an event (`@turnout/contract/app/goingAlone`). */
export const goingAloneRoutes: Route[] = [
  {
    method: "GET",
    pattern: "/events/:eventId/going-alone",
    auth: "member",
    handler: ({ app, params, member, url }) => {
      parseQuery(url, goingAloneEmptySchema);
      const mine = myGoingAlone(app.db, authed(member).member.id, params.eventId as string);
      if (mine === null) throw notFound();
      return ok(mine satisfies GoingAloneResponse);
    },
  },
  {
    method: "PUT",
    pattern: "/events/:eventId/going-alone",
    auth: "member",
    handler: async ({ app, params, member, now, url, request }) => {
      const { member: row } = authed(member);
      parseQuery(url, goingAloneEmptySchema);
      const { tellHost } = await parseBody(request, goingAloneRequestSchema);
      const result = setGoingAlone(app.db, row.id, params.eventId as string, tellHost, now, app.config.tunables);
      if (!result.ok) throw result.error === "not_found" ? notFound() : new AppError(409, "outside_window", "the event has ended");
      return noContent();
    },
  },
  {
    method: "DELETE",
    pattern: "/events/:eventId/going-alone",
    auth: "member",
    handler: async ({ app, params, member, url, request }) => {
      const { member: row } = authed(member);
      parseQuery(url, goingAloneEmptySchema);
      await parseEmptyBody(request, goingAloneEmptySchema);
      if (!clearGoingAlone(app.db, row.id, params.eventId as string)) throw notFound();
      return noContent();
    },
  },
];
