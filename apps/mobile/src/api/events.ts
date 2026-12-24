import { type InfiniteData, infiniteQueryOptions, type QueryClient, queryOptions } from "@tanstack/react-query";
import {
  type ApiEvent,
  type ApiEventDetail,
  type EventListResponse,
  eventDetailSchema,
  eventListResponseSchema,
} from "@turnout/contract/events";
import { z } from "zod";
import type { ApiClient } from "./client";
import { type EventFilters, queryKeys } from "./keys";

export type { EventFilters } from "./keys";

/** GET /tools/list_areas. The catalogue's own answer, not part of the app API, so its schema lives here and not in the contract. */
export const areaListSchema = z.object({
  areas: z.array(z.object({ slug: z.string(), label: z.string(), event_count: z.number().int().nonnegative() })),
});
export type AreaList = z.infer<typeof areaListSchema>;
export type Area = AreaList["areas"][number];

export function fetchAreas(api: ApiClient): Promise<AreaList> {
  return api.request({ root: "origin", path: "/tools/list_areas", schema: areaListSchema, auth: false });
}

/** The areas that have events, for the pills on Home. Barely changes, so it is kept a day and on disk. */
export const areasQuery = (api: ApiClient) => ({ queryKey: queryKeys.areas(), queryFn: () => fetchAreas(api) });

/** One page of listed events for these filters, or for a search, in the order the server gives them. */
export function fetchEventsPage(api: ApiClient, filters: EventFilters | { q: string }, cursor: string | null): Promise<EventListResponse> {
  return api.request({
    root: "origin",
    path: "/api/events",
    query: { ...filters, cursor: cursor ?? undefined },
    schema: eventListResponseSchema,
    auth: false,
  });
}

/**
 * `mayReadPlace` is asked before every request for a list around a place: a retry that waited for the network, and a page asked for
 * later, can go out after the person took their permission back. It gets the signal that says the list was left. Without it such a
 * list asks for nothing.
 */
export const eventsListQuery = (
  api: ApiClient,
  filters: EventFilters,
  mayReadPlace: (list: AbortSignal) => Promise<boolean> = async () => false,
) =>
  infiniteQueryOptions({
    queryKey: queryKeys.eventsList(filters),
    queryFn: async (context) => {
      if (filters.lat !== undefined) {
        // Read before the wait: it has the query cancelled once no screen shows this list, or the person signs out.
        const { signal } = context;
        if (!(await mayReadPlace(signal)) || signal.aborted) throw new Error("the place may not be read any more");
      }
      return fetchEventsPage(api, filters, context.pageParam);
    },
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
    // A list around a place is never read again by itself: Home first finds out whether it may still read the person's place.
    refetchOnWindowFocus: filters.lat === undefined,
    refetchOnReconnect: filters.lat === undefined,
  });

/**
 * A pull to refresh (or a retry) reads the first page again and drops the rest. Refetching the infinite query would read every page
 * the person scrolled through, one after another. `maxPages` cannot bound it: the server's cursor only goes forward.
 */
export async function refreshEventsList(queryClient: QueryClient, filters: EventFilters): Promise<void> {
  const queryKey = queryKeys.eventsList(filters);
  queryClient.setQueryData<InfiniteData<EventListResponse, string | null>>(
    queryKey,
    (data) => data && { pages: data.pages.slice(0, 1), pageParams: data.pageParams.slice(0, 1) },
  );
  await queryClient.refetchQueries({ queryKey, exact: true });
}

/** The answer to a search, best match first. */
export interface SearchAnswer {
  /** What was asked for. The last answer stays up while the next one loads, so it says which text it belongs to. */
  text: string;
  events: ApiEvent[];
  /** How many matched. The server sends at most 50 of them. */
  total: number;
  /** Nothing matched, and these are near misses. */
  closest: boolean;
}

/** A search is one page. Each text typed on the way has its own answer, so they are dropped soon after they leave the screen. */
export const searchQuery = (api: ApiClient, text: string) =>
  queryOptions({
    queryKey: queryKeys.eventsSearch(text),
    queryFn: async (): Promise<SearchAnswer> => {
      const page = await fetchEventsPage(api, { q: text }, null);
      // An older server does not say how many matched.
      return { text, events: page.events, total: page.total ?? page.events.length, closest: page.match === "closest" };
    },
    gcTime: 5 * 60_000,
  });

export function fetchEvent(api: ApiClient, eventId: string): Promise<ApiEventDetail> {
  return api.request({ root: "origin", path: `/api/events/${encodeURIComponent(eventId)}`, schema: eventDetailSchema, auth: false });
}

/** One event. The server answers 404 for an event that is gone, which the screen reads as "not found". */
export const eventDetailQuery = (api: ApiClient, eventId: string) => ({
  queryKey: queryKeys.eventDetail(eventId),
  queryFn: () => fetchEvent(api, eventId),
});
