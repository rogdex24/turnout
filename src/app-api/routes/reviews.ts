import {
  attendRequestSchema,
  type EventReviewsResponse,
  eventReviewsQuerySchema,
  type ReviewWriteResponse,
  reviewWriteRequestSchema,
} from "@turnout/contract/app/reviews";
import { reviewRollup, visibleReviews } from "../../catalog/reviews.js";
import { hasAttended, markAttended, myReview, writeReview } from "../../social/reviews.js";
import { authed } from "../auth.js";
import type { Route } from "../context.js";
import { AppError, notFound } from "../errors.js";
import { ok, parseBody, parseEmptyBody, parseQuery } from "../http.js";

const outsideWindow = (message: string) => new AppError(409, "outside_window", message);

const WRITE_ERRORS = {
  not_found: notFound,
  no_attendance: () => new AppError(403, "forbidden", "say you went before you review"),
  not_ended: () => outsideWindow("the event has not ended yet"),
  closed: () => outsideWindow("the review window has closed"),
} as const;

export const reviewRoutes: Route[] = [
  {
    method: "PUT",
    pattern: "/events/:eventId/attendance",
    auth: "member",
    handler: async ({ app, params, member, now, url, request }) => {
      const { member: row } = authed(member);
      parseQuery(url, attendRequestSchema);
      await parseEmptyBody(request, attendRequestSchema);
      const result = markAttended(app.db, row.id, params.eventId as string, now);
      if (!result.ok) throw result.error === "not_found" ? notFound() : outsideWindow("the event has not started yet");
      return new Response(null, { status: 204 });
    },
  },
  {
    method: "PUT",
    pattern: "/events/:eventId/review",
    auth: "member",
    handler: async ({ app, params, member, now, request }) => {
      const { member: row } = authed(member);
      const input = await parseBody(request, reviewWriteRequestSchema);
      const result = writeReview(app.db, row.id, params.eventId as string, input, now, app.config.tunables);
      if (!result.ok) throw WRITE_ERRORS[result.error]();
      return ok({ review: result.review } satisfies ReviewWriteResponse);
    },
  },
  {
    method: "GET",
    pattern: "/events/:eventId/reviews",
    auth: "member",
    handler: ({ app, params, member, url }) => {
      const { member: row } = authed(member);
      const query = parseQuery(url, eventReviewsQuerySchema);
      const eventId = params.eventId as string;
      if (app.db.query("SELECT 1 FROM listable_event WHERE id = ?").get(eventId) === null) throw notFound();
      const page = visibleReviews(app.db, eventId, query.after);
      return ok({
        rollup: reviewRollup(app.db, eventId),
        ...page,
        attended: hasAttended(app.db, row.id, eventId),
        mine: myReview(app.db, row.id, eventId),
      } satisfies EventReviewsResponse);
    },
  },
];
