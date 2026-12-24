import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { areasQuery, eventsListQuery, refreshEventsList } from "@/api/events";
import { resumeReads } from "@/api/queryClient";
import { errorKind, pendingRead } from "@/model/apiError";
import { dayGroups, istDate, listItems, mergePages } from "@/model/eventList";
import { DEFAULT_HOME_FILTERS, type HomeFilters, toEventFilters } from "@/model/homeFilters";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useHeldError } from "@/providers/useHeldError";
import { useNow } from "@/providers/useNow";
import { type HomeList, HomeView } from "./HomeView";

const CLOCK_EVERY_MS = 60_000;

/** The read of one choice of filters, named by its `key`. */
type OwnRead =
  | { status: "loading" | "ready"; key: string }
  | { status: "error"; key: string; kind: ReturnType<typeof errorKind>; retrying?: boolean };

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

  const key = JSON.stringify(filters);
  const standIn = shows.isPlaceholderData;
  const paused = shows.fetchStatus === "paused";
  // TanStack keeps the last filters' list up through every automatic retry, so a first failure is read here, not at the last one.
  const own = useHeldError<OwnRead>(
    standIn && (paused || shows.failureCount > 0)
      ? { status: "error", key, kind: paused ? "offline" : errorKind(shows.failureReason), retrying: shows.isFetching }
      : shows.data && !standIn
        ? { status: "ready", key }
        : { ...pendingRead(shows), key },
  );
  const list: HomeList =
    own.status === "error" && own.key === key
      ? own
      : shows.data
        ? { status: "ready", items: listItems(dayGroups(mergePages(shows.data.pages), now)), standIn }
        : { status: "loading" };

  // The filters that were pulled to refresh. It is forgotten when that read stops for any reason, so a later one cannot show the spinner.
  const [pulled, setPulled] = useState<string | null>(null);
  const refreshing = pulled === key && list.status === "ready" && shows.isRefetching && !shows.isFetchingNextPage;
  if (pulled !== null && !refreshing) setPulled(null);

  const retry = () => {
    resumeReads();
    void refreshEventsList(queryClient, filters);
  };
  const refresh = () => {
    if (list.status === "error") return retry();
    setPulled(key);
    void refreshEventsList(queryClient, filters);
  };

  return (
    <HomeView
      list={list}
      areas={(areas.data?.areas ?? []).filter((entry) => entry.event_count > 0)}
      filters={homeFilters}
      onChangeFilters={setHomeFilters}
      offline={offline}
      refreshing={refreshing}
      onRefresh={refresh}
      onEndReached={() => {
        if (shows.hasNextPage && !shows.isFetchingNextPage && !shows.isFetchNextPageError) void shows.fetchNextPage();
      }}
      more={shows.isFetchingNextPage ? "loading" : shows.isFetchNextPageError ? "failed" : "idle"}
      onRetryMore={() => void shows.fetchNextPage()}
      onRetry={retry}
      onOpenEvent={onOpenEvent}
    />
  );
}
