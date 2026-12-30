import type { QueryClient } from "@tanstack/react-query";
import {
  type EventReviewsResponse,
  eventReviewsResponseSchema,
  type ReviewWriteRequest,
  type ReviewWriteResponse,
  reviewWriteResponseSchema,
} from "@turnout/contract/app/reviews";
import { z } from "zod";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

const eventPath = (eventId: string) => `/events/${encodeURIComponent(eventId)}`;

/** One page of an event's reviews, with the caller's attendance, their own review and the review window. */
export function fetchEventReviews(api: ApiClient, eventId: string, after?: string): Promise<EventReviewsResponse> {
  return api.request({ path: `${eventPath(eventId)}/reviews`, query: { after }, schema: eventReviewsResponseSchema });
}

/** The first page only: the event page shows three, and the review form reads `mine` and the window. */
export const eventReviewsQuery = (api: ApiClient, eventId: string) => ({
  queryKey: queryKeys.reviews(eventId),
  queryFn: () => fetchEventReviews(api, eventId),
});

/** "I went". 204 the first time and on a repeat; 409 `outside_window` before the event starts. */
export async function markAttended(api: ApiClient, eventId: string): Promise<void> {
  await api.request({ method: "PUT", path: `${eventPath(eventId)}/attendance`, body: {}, schema: z.unknown() });
}

/** Mutation options for "I went". The cached reviews take it, so the event page and the review form both move on. */
export const attendMutation = (api: ApiClient, queryClient: QueryClient, eventId: string) => ({
  mutationFn: () => markAttended(api, eventId),
  onSuccess: async () => {
    // A read that began before the write would answer that they did not go.
    await queryClient.cancelQueries({ queryKey: queryKeys.reviews(eventId) });
    updateCachedReviews(queryClient, eventId, (reviews) => ({ ...reviews, attended: true }));
    void queryClient.invalidateQueries({ queryKey: queryKeys.passport() });
  },
});

/** Writes or replaces the caller's review. 403 without attendance or for a removed review, 409 outside the window. */
export function writeReview(api: ApiClient, eventId: string, review: ReviewWriteRequest): Promise<ReviewWriteResponse> {
  return api.request({ method: "PUT", path: `${eventPath(eventId)}/review`, body: review, schema: reviewWriteResponseSchema });
}

/** Folds a change into the cached first page, so the event page updates without a refetch. */
export function updateCachedReviews(
  queryClient: QueryClient,
  eventId: string,
  change: (reviews: EventReviewsResponse) => EventReviewsResponse,
): void {
  queryClient.setQueryData<EventReviewsResponse>(queryKeys.reviews(eventId), (data) => data && change(data));
}

/**
 * After a write: show the member's review at once, then refetch the event's rollup and review list. Every cached host page goes
 * stale too, since a host's rating covers this event and the review screen does not know which host runs it.
 */
export function reviewWritten(queryClient: QueryClient, eventId: string, review: ReviewWriteResponse["review"]): void {
  updateCachedReviews(queryClient, eventId, (reviews) => ({ ...reviews, mine: review }));
  void queryClient.invalidateQueries({ queryKey: queryKeys.reviews(eventId) });
  void queryClient.invalidateQueries({ queryKey: queryKeys.organisers() });
}
