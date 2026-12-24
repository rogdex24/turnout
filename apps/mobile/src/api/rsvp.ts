import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { type RsvpRequest, type RsvpResponse, rsvpResponseSchema } from "@turnout/contract/app/rsvp";
import { z } from "zod";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";

const path = (eventId: string) => `/events/${encodeURIComponent(eventId)}/rsvp`;

/** GET /events/:id/rsvp: the member's own "I'm coming". Needs a signed-in member. */
export const rsvpQuery = (api: ApiClient, eventId: string) =>
  queryOptions({ queryKey: queryKeys.rsvp(eventId), queryFn: () => api.request({ path: path(eventId), schema: rsvpResponseSchema }) });

/** Offline, a change fails now. Queued, it would hand over details later, after the member was told nothing and may have moved on. */
const networkMode = "always" as const;

/** Mutation options for "I'm coming" (PUT /events/:id/rsvp). The server saves the event too, so the saves are read again. */
export function comingMutation(api: ApiClient, queryClient: QueryClient, eventId: string) {
  const key = queryKeys.rsvp(eventId);
  return {
    networkMode,
    mutationFn: (choice: RsvpRequest) => api.request({ method: "PUT", path: path(eventId), body: choice, schema: rsvpResponseSchema }),
    // Written before the re-read, so the event page behind the form already shows the answer.
    onSuccess: (saved: RsvpResponse) => void queryClient.setQueryData<RsvpResponse>(key, saved),
    // On a failure too: the server may have saved it and only the reply got lost.
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      void queryClient.invalidateQueries({ queryKey: queryKeys.saves() });
    },
  };
}

/** Mutation options for "I can't come" (DELETE /events/:id/rsvp), shown only once the server has it: until then the host may still get the details. */
export function notComingMutation(api: ApiClient, queryClient: QueryClient, eventId: string) {
  const key = queryKeys.rsvp(eventId);
  return {
    networkMode,
    mutationFn: () => api.request({ method: "DELETE", path: path(eventId), body: {}, schema: z.void() }),
    onSuccess: () => void queryClient.setQueryData<RsvpResponse>(key, { rsvp: null }),
    onSettled: () => void queryClient.invalidateQueries({ queryKey: key }),
  };
}
