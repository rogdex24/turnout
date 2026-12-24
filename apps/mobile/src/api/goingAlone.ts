import { type QueryClient, queryOptions } from "@tanstack/react-query";
import { type GoingAloneResponse, goingAloneResponseSchema } from "@turnout/contract/app/goingAlone";
import type { ApiEventDetail } from "@turnout/contract/events";
import { z } from "zod";
import type { ApiClient } from "./client";
import { queryKeys } from "./keys";
import { changeCached } from "./queryClient";

const path = (eventId: string) => `/events/${encodeURIComponent(eventId)}/going-alone`;

/** GET /events/:id/going-alone: the caller's own mark. Needs a signed-in member. */
export const goingAloneQuery = (api: ApiClient, eventId: string) =>
  queryOptions({
    queryKey: queryKeys.goingAlone(eventId),
    queryFn: () => api.request({ path: path(eventId), schema: goingAloneResponseSchema }),
  });

/** `going` false takes the mark back; `tellHost` is ignored then. */
export type GoingAloneChange = { going: boolean; tellHost: boolean };

/** PUT or DELETE /events/:id/going-alone. 204 the first time and on a repeat. */
export function putGoingAlone(api: ApiClient, eventId: string, { going, tellHost }: GoingAloneChange): Promise<void> {
  return api.request({ method: going ? "PUT" : "DELETE", path: path(eventId), body: going ? { tellHost } : {}, schema: z.void() });
}

/**
 * Mutation options with the optimistic change and its undo, so the control answers at once. After it settles the mark and the
 * event's public count are read again.
 */
export function goingAloneMutation(api: ApiClient, queryClient: QueryClient, eventId: string) {
  const key = queryKeys.goingAlone(eventId);
  return {
    mutationFn: (change: GoingAloneChange) => putGoingAlone(api, eventId, change),
    onMutate: async ({ going, tellHost }: GoingAloneChange) => ({
      undo: await changeCached<GoingAloneResponse>(queryClient, key, () => ({ goingAlone: going ? { mine: true, tellHost } : null })),
    }),
    onError: (_error: unknown, _change: GoingAloneChange, context: { undo: () => void } | undefined) => context?.undo(),
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: key });
      // By the id in the answer: a link opens the page under the event's slug.
      void queryClient.invalidateQueries({
        queryKey: queryKeys.eventDetails(),
        predicate: ({ state }) => (state.data as ApiEventDetail | undefined)?.id === eventId,
      });
    },
  };
}
