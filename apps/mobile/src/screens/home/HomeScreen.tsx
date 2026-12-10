import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { areasQuery, eventsListQuery, refreshEventsList } from "@/api/events";
import { pendingRead } from "@/model/apiError";
import { dayGroups, listItems, mergePages } from "@/model/eventList";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { type HomeList, HomeView } from "./HomeView";

const CLOCK_EVERY_MS = 60_000;

export interface HomeScreenProps {
  onOpenEvent: (publicId: string) => void;
}

/** The Shows tab on live data: the shows by day and the area pills from the catalogue. */
export function HomeScreen({ onOpenEvent }: HomeScreenProps) {
  const api = useApi();
  const { connectivity, queryClient } = useDeps();
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const now = useNow(CLOCK_EVERY_MS);
  const [area, setArea] = useState<string | null>(null);
  const areas = useQuery(areasQuery(api));
  // The last area's list stays up while a new one loads, so the list and the pill row are not swapped for the loading view and reset.
  const filters = area === null ? {} : { area };
  const shows = useInfiniteQuery({ ...eventsListQuery(api, filters), placeholderData: keepPreviousData });

  const list: HomeList = shows.data
    ? { status: "ready", items: listItems(dayGroups(mergePages(shows.data.pages), now)) }
    : pendingRead(shows);

  return (
    <HomeView
      list={list}
      areas={(areas.data?.areas ?? []).filter((entry) => entry.event_count > 0)}
      selectedArea={area}
      onSelectArea={setArea}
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
