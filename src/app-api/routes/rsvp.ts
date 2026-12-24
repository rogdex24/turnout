import { type RsvpResponse, rsvpEmptySchema, rsvpRequestSchema } from "@turnout/contract/app/rsvp";
import { clearRsvp, myRsvp, setRsvp } from "../../social/rsvp.js";
import { authed } from "../auth.js";
import type { Route } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { ok, parseBody, parseEmptyBody, parseQuery } from "../http.js";

const noContent = () => new Response(null, { status: 204 });

/** "I'm coming" to an event with no booking page (`@turnout/contract/app/rsvp`). */
export const rsvpRoutes: Route[] = [
  {
    method: "GET",
    pattern: "/events/:eventId/rsvp",
    auth: "member",
    handler: (context) => {
      const { app, params, url } = context;
      parseQuery(url, rsvpEmptySchema);
      const mine = myRsvp(app.db, authed(context).member.id, params.eventId as string);
      if (mine === null) throw notFound();
      return ok(mine satisfies RsvpResponse);
    },
  },
  {
    method: "PUT",
    pattern: "/events/:eventId/rsvp",
    auth: "member",
    handler: async (context) => {
      const { app, params, now, url, request } = context;
      parseQuery(url, rsvpEmptySchema);
      const choice = await parseBody(request, rsvpRequestSchema);
      const { member: row } = authed(context);
      const result = setRsvp(app.db, row.id, params.eventId as string, choice, now, app.config.tunables);
      if (result.ok) return ok(myRsvp(app.db, row.id, params.eventId as string) satisfies RsvpResponse | null);
      if (result.error === "not_found") throw notFound();
      throw new AppError(409, result.error, result.error === "outside_window" ? "the event has started" : "this event is booked on a page");
    },
  },
  {
    method: "DELETE",
    pattern: "/events/:eventId/rsvp",
    auth: "member",
    handler: async (context) => {
      const { app, params, now, url, request } = context;
      parseQuery(url, rsvpEmptySchema);
      await parseEmptyBody(request, rsvpEmptySchema);
      const { member: row } = authed(context);
      if (!clearRsvp(app.db, row.id, params.eventId as string, now)) throw notFound();
      return noContent();
    },
  },
];
