import { infiniteQueryOptions, queryOptions } from "@tanstack/react-query";
import {
  type ApiEvent,
  type ApiEventDetail,
  type EventListResponse,
  eventDetailSchema,
  eventListResponseSchema,
} from "@turnout/contract/events";
import { istDate } from "../model/eventList";
import type { ApiClient } from "./client";
import { type EventFilters, queryKeys } from "./keys";

export type { EventFilters } from "./keys";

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

export const eventsListQuery = (api: ApiClient, filters: EventFilters) =>
  infiniteQueryOptions({
    queryKey: queryKeys.eventsList(filters),
    queryFn: (context) => fetchEventsPage(api, filters, context.pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_cursor,
  });

const YEAR_MS = 365 * 86_400_000;
/** The server's own cap. An older one caps at 200, and the cursor brings the rest. */
const HOME_PAGE = 1000;
/** Far more than the city has. It only stops a cursor that never ends. */
const HOME_PAGES = 10;

/**
 * Everything to come, for Home. It is read whole and filtered on the phone, so each choice can say how many events it leaves, a choice
 * takes no wait and works offline, and where the person is stays on the phone. The dates are sent because without them the server
 * stops after seven days.
 */
export const homeEventsQuery = (api: ApiClient) =>
  queryOptions({
    queryKey: queryKeys.eventsHome(),
    queryFn: async (): Promise<ApiEvent[]> => {
      const now = Date.now();
      const filters: EventFilters = { from: istDate(now), to: istDate(now + YEAR_MS), limit: HOME_PAGE };
      const events = new Map<string, ApiEvent>();
      let cursor: string | null = null;
      for (let page = 0; page < HOME_PAGES; page += 1) {
        const answer: EventListResponse = await fetchEventsPage(api, filters, cursor);
        // By id: the catalogue can move between two pages and send one twice.
        for (const event of answer.events) events.set(event.id, event);
        cursor = answer.next_cursor;
        if (cursor === null) break;
      }
      return [...events.values()];
    },
  });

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
  return api.request({
    root: "origin",
    path: `/api/events/${encodeURIComponent(eventId)}`,
    // An event that was called off is answered only to an app that asks, because it has to say so.
    query: { called_off: "1" },
    schema: eventDetailSchema,
    auth: false,
  });
}

/**
 * One event. The server answers 404 for an event that is gone, which the screen reads as "not found". A link opens it by its slug, and Saved and
 * the lists by its id, so the answer is kept under the id too: with no signal it is found from either.
 */
export const eventDetailQuery = (api: ApiClient, eventId: string) =>
  queryOptions({
    queryKey: queryKeys.eventDetail(eventId),
    queryFn: async ({ client }) => {
      const event = await fetchEvent(api, eventId);
      if (event.id !== eventId) client.setQueryData(queryKeys.eventDetail(event.id), event);
      return event;
    },
  });
