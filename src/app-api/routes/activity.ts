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
  bookingLink,
  bookingState,
  listFollows,
  listGoneSaves,
  listSavedEvents,
  recordClick,
  setBookingAnswer,
  setEventSaved,
  setFollow,
} from "../../social/activity.js";
import { memberEventChanges } from "../../social/eventChanges.js";
import { authed } from "../auth.js";
import type { RequestContext, Route } from "../context.js";
import { notFound } from "../errors.js";
import { ok, parseBody, parseEmptyBody, parseQuery } from "../http.js";
import { consumeAll, rateKey } from "../rateLimit.js";

const noContent = () => new Response(null, { status: 204 });

const save =
  (saved: boolean) =>
  async (context: RequestContext): Promise<Response> => {
    const { app, params, now, url, request } = context;
    parseQuery(url, activityToggleRequestSchema);
    await parseEmptyBody(request, activityToggleRequestSchema);
    const { member: row } = authed(context);
    if (!setEventSaved(app.db, row.id, params.eventId as string, saved, now, app.config.tunables)) throw notFound();
    return noContent();
  };

const follow =
  (kind: FollowKind, param: string, on: boolean) =>
  async (context: RequestContext): Promise<Response> => {
    const { app, params, now, url, request } = context;
    parseQuery(url, activityToggleRequestSchema);
    await parseEmptyBody(request, activityToggleRequestSchema);
    const { member: row } = authed(context);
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
    handler: (context) => {
      const { app, url, now } = context;
      parseQuery(url, activityListQuerySchema);
      const { id } = authed(context).member;
      return ok({
        saves: listSavedEvents(app.db, id, now),
        gone: listGoneSaves(app.db, id, now),
        changes: memberEventChanges(app.db, id, now, app.config.tunables),
      } satisfies SavedEventsResponse);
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
    handler: (context) => {
      parseQuery(context.url, activityListQuerySchema);
      return ok({ follows: listFollows(context.app.db, authed(context).member.id) } satisfies FollowsResponse);
    },
  },
  {
    method: "POST",
    pattern: "/events/:eventId/click",
    auth: "member",
    handler: async (context) => {
      const { app, params, url, request } = context;
      parseQuery(url, activityToggleRequestSchema);
      const input = await parseBody(request, clickRequestSchema);
      const now = app.now();
      const { member: row } = authed(context);
      const eventId = params.eventId as string;
      if (bookingLink(app.db, eventId) === null) throw notFound();
      // Our own phones, and a member past the limit, get the same answer and are not counted: clicks are what a host pays for.
      const limit = {
        name: "click",
        key: rateKey(app.config.otpPepper, "click", row.id),
        rule: app.config.tunables.rate.clickPerMemberHour,
      };
      if (!app.config.statsExcludedMembers.includes(row.id) && consumeAll(app.db, [limit], now).ok)
        recordClick(
          app.db,
          { eventId, channel: "app", memberId: row.id, anonId: null, refCode: input.refCode ?? null, now },
          app.config.tunables,
        );
      return noContent();
    },
  },
  {
    method: "GET",
    pattern: "/events/:eventId/booking",
    auth: "member",
    handler: (context) => {
      const { app, params, url } = context;
      parseQuery(url, activityToggleRequestSchema);
      const state = bookingState(app.db, authed(context).member.id, params.eventId as string);
      if (state === null) throw notFound();
      return ok({ state } satisfies BookingResponse);
    },
  },
  {
    method: "PUT",
    pattern: "/events/:eventId/booking",
    auth: "member",
    handler: async (context) => {
      const { app, params, now, url, request } = context;
      parseQuery(url, activityToggleRequestSchema);
      const { booked } = await parseBody(request, bookingAnswerRequestSchema);
      const { member: row } = authed(context);
      if (!setBookingAnswer(app.db, row.id, params.eventId as string, booked, now)) throw notFound();
      return noContent();
    },
  },
];
