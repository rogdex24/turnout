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
    handler: ({ app, params, member, url }) => {
      parseQuery(url, rsvpEmptySchema);
      const mine = myRsvp(app.db, authed(member).member.id, params.eventId as string);
      if (mine === null) throw notFound();
      return ok(mine satisfies RsvpResponse);
    },
  },
  {
    method: "PUT",
    pattern: "/events/:eventId/rsvp",
    auth: "member",
    handler: async ({ app, params, member, now, url, request }) => {
      const { member: row } = authed(member);
      parseQuery(url, rsvpEmptySchema);
      const choice = await parseBody(request, rsvpRequestSchema);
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
    handler: async ({ app, params, member, now, url, request }) => {
      const { member: row } = authed(member);
      parseQuery(url, rsvpEmptySchema);
      await parseEmptyBody(request, rsvpEmptySchema);
      if (!clearRsvp(app.db, row.id, params.eventId as string, now)) throw notFound();
      return noContent();
    },
  },
];
