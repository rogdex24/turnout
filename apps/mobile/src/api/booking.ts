import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { type BookingResponse, bookingResponseSchema } from "@turnout/contract/app/activity";
import { z } from "zod";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

const path = (eventId: string) => `/events/${encodeURIComponent(eventId)}/booking`;

/** GET /events/:id/booking: whether to ask the member if they booked. Needs a signed-in member. */
export const bookingQuery = (api: ApiClient, eventId: string) =>
  queryOptions({
    queryKey: queryKeys.booking(eventId),
    queryFn: () => api.request({ path: path(eventId), schema: bookingResponseSchema }),
  });

/** Mutation options for the answer (PUT /events/:id/booking), with the optimistic change and its undo. */
export function bookingMutation(api: ApiClient, queryClient: QueryClient, eventId: string) {
  const key = queryKeys.booking(eventId);
  return {
    mutationFn: (booked: boolean) => api.request({ method: "PUT", path: path(eventId), body: { booked }, schema: z.void() }),
    onMutate: async (booked: boolean) => {
      await queryClient.cancelQueries({ queryKey: key });
      const before = queryClient.getQueryData<BookingResponse>(key);
      queryClient.setQueryData<BookingResponse>(key, { state: booked ? "booked" : "none" });
      return { before };
    },
    onError: (_error: unknown, _booked: boolean, context: { before: BookingResponse | undefined } | undefined) => {
      queryClient.setQueryData(key, context?.before);
    },
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  };
}

/**
 * The booking page was opened: ask now, without waiting for the server to count the tap. Someone who already said yes is not asked
 * again, so the first read is waited for; one that fails counts as no answer yet.
 */
export async function askBooked(api: ApiClient, queryClient: QueryClient, eventId: string): Promise<void> {
  const query = bookingQuery(api, eventId);
  const known = await queryClient.ensureQueryData(query).catch(() => undefined);
  if (known?.state === "booked") return;
  // A second read still under way may have begun before the tap, and would take the question away.
  await queryClient.cancelQueries({ queryKey: query.queryKey });
  queryClient.setQueryData<BookingResponse>(query.queryKey, { state: "ask" });
}
