import { type InfiniteData, type QueryClient, useIsRestoring } from "@tanstack/react-query";
import type { ApiEvent, EventListResponse } from "@turnout/contract/events";
import { useState } from "react";
import { useDeps } from "@/providers/AppProviders";
import { queryKeys } from "./keys";

/** The event from the lists the phone holds, Home's and each host's dates, the one read last first. */
export function findEventCopy(queryClient: QueryClient, eventId: string): ApiEvent | undefined {
  const lists = [queryKeys.eventsHome(), ["events", "list"]]
    .flatMap((queryKey) => queryClient.getQueryCache().findAll({ queryKey }))
    .sort((a, b) => b.state.dataUpdatedAt - a.state.dataUpdatedAt);
  for (const { state } of lists) {
    const data = state.data as ApiEvent[] | InfiniteData<EventListResponse> | undefined;
    const events = Array.isArray(data) ? data : data?.pages.flatMap((page) => page.events);
    const event = events?.find((entry) => entry.id === eventId);
    if (event) return event;
  }
  return undefined;
}

/**
 * The list's copy of an event, to draw the top of its page before the detail is in. Read once per event, so a list refreshed behind the page does
 * not change it, and once more when the disk cache is back after a cold start. Once the server says the event is `gone` the copy is
 * dropped for good: the next read would otherwise bring it back while it is under way.
 */
export function useEventCopy(eventId: string, gone: boolean): ApiEvent | undefined {
  const { queryClient } = useDeps();
  const restoring = useIsRestoring();
  const [kept, setKept] = useState(() => ({ eventId, restoring, event: findEventCopy(queryClient, eventId) }));
  if (kept.eventId !== eventId || kept.restoring !== restoring) {
    setKept({ eventId, restoring, event: findEventCopy(queryClient, eventId) });
  } else if (gone && kept.event) setKept({ ...kept, event: undefined });
  return kept.event;
}
