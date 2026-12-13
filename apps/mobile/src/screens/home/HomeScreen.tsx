import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { areasQuery, eventsListQuery, refreshEventsList } from "@/api/events";
import { pendingRead } from "@/model/apiError";
import { dayGroups, istDate, listItems, mergePages } from "@/model/eventList";
import { DEFAULT_HOME_FILTERS, type HomeFilters, toEventFilters } from "@/model/homeFilters";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { type HomeList, HomeView } from "./HomeView";

const CLOCK_EVERY_MS = 60_000;

export interface HomeScreenProps {
  onOpenEvent: (eventId: string) => void;
}

/** The Events tab on live data: the events by day, filtered, and the area pills from the catalogue. */
export function HomeScreen({ onOpenEvent }: HomeScreenProps) {
  const api = useApi();
  const { connectivity, queryClient } = useDeps();
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const now = useNow(CLOCK_EVERY_MS);
  const [homeFilters, setHomeFilters] = useState<HomeFilters>(DEFAULT_HOME_FILTERS);
  const areas = useQuery(areasQuery(api));
  // The last area's list stays up while a new one loads, so the list and the pill row are not swapped for the loading view and reset.
  // Keyed on the IST day, not the minute, so the weekend dates (and the query key) change only when the day does.
  const today = istDate(now);
  const filters = toEventFilters(homeFilters, Date.parse(`${today}T12:00:00+05:30`));
  const shows = useInfiniteQuery({ ...eventsListQuery(api, filters), placeholderData: keepPreviousData });

  const list: HomeList = shows.data
    ? { status: "ready", items: listItems(dayGroups(mergePages(shows.data.pages), now)) }
    : pendingRead(shows);

  return (
    <HomeView
      list={list}
      areas={(areas.data?.areas ?? []).filter((entry) => entry.event_count > 0)}
      filters={homeFilters}
      onChangeFilters={setHomeFilters}
      offline={offline}
      refreshing={shows.isRefetching && !shows.isFetchingNextPage}
      onRefresh={() => void refreshEventsList(queryClient, filters)}
      onEndReached={() => {
        if (shows.hasNextPage && !shows.isFetchingNextPage && !shows.isFetchNextPageError) void shows.fetchNextPage();
      }}
      more={shows.isFetchingNextPage ? "loading" : shows.isFetchNextPageError ? "failed" : "idle"}
      onRetryMore={() => void shows.fetchNextPage()}
      onRetry={() => void refreshEventsList(queryClient, filters)}
      onOpenEvent={onOpenEvent}
    />
  );
}
