import {
  activityListQuerySchema,
  activityToggleRequestSchema,
  type BookingResponse,
  bookingAnswerRequestSchema,
  clickRequestSchema,
  type FollowKind,
  type FollowsResponse,
  type SavedEventsResponse,
} from "@turnout/contract/app/activity";
import {
  bookingState,
  listFollows,
  listSavedEvents,
  recordClick,
  setBookingAnswer,
  setEventSaved,
  setFollow,
} from "../../social/activity.js";
import { authed } from "../auth.js";
import type { RequestContext, Route } from "../context.js";
import { notFound } from "../errors.js";
import { ok, parseBody, parseEmptyBody, parseQuery } from "../http.js";

const noContent = () => new Response(null, { status: 204 });

const save =
  (saved: boolean) =>
  async ({ app, params, member, now, url, request }: RequestContext): Promise<Response> => {
    const { member: row } = authed(member);
    parseQuery(url, activityToggleRequestSchema);
    await parseEmptyBody(request, activityToggleRequestSchema);
    if (!setEventSaved(app.db, row.id, params.eventId as string, saved, now, app.config.tunables)) throw notFound();
    return noContent();
  };

const follow =
  (kind: FollowKind, param: string, on: boolean) =>
  async ({ app, params, member, now, url, request }: RequestContext): Promise<Response> => {
    const { member: row } = authed(member);
    parseQuery(url, activityToggleRequestSchema);
    await parseEmptyBody(request, activityToggleRequestSchema);
    if (!setFollow(app.db, row.id, kind, params[param] as string, on, now)) throw notFound();
    return noContent();
  };

export const activityRoutes: Route[] = [
  { method: "PUT", pattern: "/events/:eventId/save", auth: "member", handler: save(true) },
  { method: "DELETE", pattern: "/events/:eventId/save", auth: "member", handler: save(false) },
  {
    method: "GET",
    pattern: "/saves",
    auth: "member",
    handler: ({ app, url, member, now }) => {
      parseQuery(url, activityListQuerySchema);
      return ok({ saves: listSavedEvents(app.db, authed(member).member.id, now) } satisfies SavedEventsResponse);
    },
  },
  { method: "PUT", pattern: "/organisers/:organiserId/follow", auth: "member", handler: follow("organiser", "organiserId", true) },
  { method: "DELETE", pattern: "/organisers/:organiserId/follow", auth: "member", handler: follow("organiser", "organiserId", false) },
  { method: "PUT", pattern: "/series/:seriesId/follow", auth: "member", handler: follow("series", "seriesId", true) },
  { method: "DELETE", pattern: "/series/:seriesId/follow", auth: "member", handler: follow("series", "seriesId", false) },
  {
    method: "GET",
    pattern: "/follows",
    auth: "member",
    handler: ({ app, url, member }) => {
      parseQuery(url, activityListQuerySchema);
      return ok({ follows: listFollows(app.db, authed(member).member.id) } satisfies FollowsResponse);
    },
  },
  {
    method: "POST",
    pattern: "/events/:eventId/click",
    auth: "member",
    handler: async ({ app, params, member, now, url, request }) => {
      const { member: row } = authed(member);
      parseQuery(url, activityToggleRequestSchema);
      const input = await parseBody(request, clickRequestSchema);
      const eventId = params.eventId as string;
      const target = recordClick(app.db, { eventId, channel: "app", memberId: row.id, anonId: null, refCode: input.refCode ?? null, now });
      if (target === null) throw notFound();
      return noContent();
    },
  },
  {
    method: "GET",
    pattern: "/events/:eventId/booking",
    auth: "member",
    handler: ({ app, params, url, member }) => {
      parseQuery(url, activityToggleRequestSchema);
      const state = bookingState(app.db, authed(member).member.id, params.eventId as string);
      if (state === null) throw notFound();
      return ok({ state } satisfies BookingResponse);
    },
  },
  {
    method: "PUT",
    pattern: "/events/:eventId/booking",
    auth: "member",
    handler: async ({ app, params, member, now, url, request }) => {
      const { member: row } = authed(member);
      parseQuery(url, activityToggleRequestSchema);
      const { booked } = await parseBody(request, bookingAnswerRequestSchema);
      if (!setBookingAnswer(app.db, row.id, params.eventId as string, booked, now)) throw notFound();
      return noContent();
    },
  },
];
