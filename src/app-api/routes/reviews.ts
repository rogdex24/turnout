import {
  attendRequestSchema,
  type EventReviewsResponse,
  eventReviewsQuerySchema,
  type PassportResponse,
  type ReviewWriteResponse,
  reviewWriteRequestSchema,
} from "@turnout/contract/app/reviews";
import { reviewRollup, visibleReviews } from "../../catalog/reviews.js";
import { eventReviewWindow, hasAttended, markAttended, myReview, passportOf, removeAttendance, writeReview } from "../../social/reviews.js";
import { authed, requireMember } from "../auth.js";
import type { Route } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { ok, parseBody, parseEmptyBody, parseQuery } from "../http.js";
import { enforce } from "../rateLimit.js";

const outsideWindow = (message: string) => new AppError(409, "outside_window", message);

const WRITE_ERRORS = {
  not_found: notFound,
  no_attendance: () => new AppError(403, "forbidden", "say you went before you review"),
  removed: () => new AppError(403, "forbidden", "this review was removed and cannot be edited"),
  not_ended: () => outsideWindow("the event has not ended yet"),
  closed: () => outsideWindow("the review window has closed"),
} as const;

export const reviewRoutes: Route[] = [
  {
    method: "PUT",
    pattern: "/events/:eventId/attendance",
    auth: "member",
    handler: async (context) => {
      parseQuery(context.url, attendRequestSchema);
      await parseEmptyBody(context.request, attendRequestSchema);
      const { app, now } = context;
      const memberId = authed(context).member.id;
      enforce(app.db, app.config.otpPepper, "attend", memberId, app.config.tunables.rate.attendPerMemberDay, now);
      const result = markAttended(app.db, memberId, context.params.eventId as string, now);
      if (!result.ok) throw result.error === "not_found" ? notFound() : outsideWindow("the event has not started yet");
      return new Response(null, { status: 204 });
    },
  },
  {
    method: "DELETE",
    pattern: "/events/:eventId/attendance",
    auth: "member",
    handler: async (context) => {
      parseQuery(context.url, attendRequestSchema);
      await parseEmptyBody(context.request, attendRequestSchema);
      if (!removeAttendance(context.app.db, authed(context).member.id, context.params.eventId as string))
        throw new AppError(403, "forbidden", "the review of this event was taken down, so it stays");
      return new Response(null, { status: 204 });
    },
  },
  {
    method: "GET",
    pattern: "/me/passport",
    auth: "member",
    handler: (context) => {
      parseQuery(context.url, attendRequestSchema);
      return ok({ stamps: passportOf(context.app.db, authed(context).member.id) } satisfies PassportResponse);
    },
  },
  {
    method: "PUT",
    pattern: "/events/:eventId/review",
    auth: "member",
    handler: async (context) => {
      const { app, params, now } = context;
      const input = await parseBody(context.request, reviewWriteRequestSchema);
      const result = writeReview(app.db, authed(context).member.id, params.eventId as string, input, now, app.config.tunables);
      if (!result.ok) throw WRITE_ERRORS[result.error]();
      return ok({ review: result.review } satisfies ReviewWriteResponse);
    },
  },
  {
    method: "GET",
    pattern: "/events/:eventId/reviews",
    // Public, as the website shows the same reviews. A caller who sends a token must send a good one, and also gets their own.
    auth: "none",
    handler: async (context) => {
      const { app, params, url, request, now } = context;
      const row = request.headers.has("authorization") ? (await requireMember(context)).member : null;
      const query = parseQuery(url, eventReviewsQuerySchema);
      const eventId = params.eventId as string;
      const reviewWindow = eventReviewWindow(app.db, eventId, now, app.config.tunables);
      if (reviewWindow === null) throw notFound();
      const page = visibleReviews(app.db, eventId, query.after);
      return ok({
        rollup: reviewRollup(app.db, "event", eventId),
        ...page,
        reviewWindow,
        ...(row === null ? {} : { attended: hasAttended(app.db, row.id, eventId), mine: myReview(app.db, row.id, eventId) }),
      } satisfies EventReviewsResponse);
    },
  },
];
