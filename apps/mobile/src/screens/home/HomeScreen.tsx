import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Linking } from "react-native";
import { telemetry } from "@/analytics";
import { areasQuery, type EventFilters, eventsListQuery, refreshEventsList } from "@/api/events";
import { locationAllowed } from "@/api/location";
import { nativeLocation } from "@/api/locationNative";
import { pendingRead, stalledOffline } from "@/model/apiError";
import { dayGroups, istDate, listItems, mergePages } from "@/model/eventList";
import { clearFilters, DEFAULT_HOME_FILTERS, filterNames, type HomeFilters, toEventFilters } from "@/model/homeFilters";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { findNearMe, findNearMeAgain } from "@/providers/location";
import { useNow } from "@/providers/useNow";
import { type HomeList, HomeView, type HomeViewProps } from "./HomeView";

const CLOCK_EVERY_MS = 60_000;
/** A choice of filters counts as used once its list has stood this long: the taps on the way to it do not. */
export const FILTERS_SETTLE_MS = 1_000;

export interface HomeScreenProps {
  onOpenEvent: (eventId: string) => void;
  onSearch: () => void;
}

/** The Events tab on live data: the events by day, filtered, and the area pills from the catalogue. */
export function HomeScreen({ onOpenEvent, onSearch }: HomeScreenProps) {
  const api = useApi();
  const deps = useDeps();
  const { connectivity, queryClient, prefs } = deps;
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const now = useNow(CLOCK_EVERY_MS);
  const [homeFilters, setHomeFilters] = useState<HomeFilters>(DEFAULT_HOME_FILTERS);
  const [near, setNear] = useState<HomeViewProps["near"]>("idle");
  /** A pull that has not begun to read yet: the phone is still looking for itself. */
  const [pulled, setPulled] = useState(false);
  const search = useRef(0);
  /** Counts the filters picked, apart from `search`: they do not end a tap on Near me that is still looking. */
  const picks = useRef(0);
  const areas = useQuery(areasQuery(api));
  // The last area's list stays up while a new one loads, so the list and the pill row are not swapped for the loading view and reset.
  // Keyed on the IST day, not the minute, so the weekend dates (and the query key) change only when the day does.
  const today = istDate(now);
  const eventFilters = (chosen: HomeFilters) => toEventFilters(chosen, Date.parse(`${today}T12:00:00+05:30`));
  const filters = eventFilters(homeFilters);
  /** Ends Near me when the answer is no: the phone's location can be switched off with the app in front, and no return tells us. */
  const mayReadPlace = async (list: AbortSignal) => {
    const may = await locationAllowed(prefs, nativeLocation).catch(() => false);
    // The list on screen finds out for itself.
    if (!may && !list.aborted) setHomeFilters((current) => (current.near === null ? current : { ...current, near: null }));
    return may;
  };
  const listQuery = (wanted: EventFilters) => eventsListQuery(api, wanted, mayReadPlace);
  const shows = useInfiniteQuery({ ...listQuery(filters), placeholderData: keepPreviousData });

  const names = filterNames(homeFilters).join(",");
  // Near me finds the person again by itself, which is not another choice of theirs.
  const picked = JSON.stringify({ ...homeFilters, near: homeFilters.near !== null });
  // The choice whose list is on screen.
  const [listed, setListed] = useState(picked);
  if (shows.data && !shows.isPlaceholderData && listed !== picked) setListed(picked);

  const stalled = stalledOffline({ isPending: shows.isPlaceholderData, fetchStatus: shows.fetchStatus, failureCount: shows.failureCount });
  let list: HomeList;
  // Without a network the last choice's list would stay up under the new one. Near me's own list stays when the person has only moved.
  if (stalled && listed !== picked) list = { status: "error", kind: "offline" };
  else if (shows.data) list = { status: "ready", items: listItems(dayGroups(mergePages(shows.data.pages), now)) };
  else list = pendingRead(shows);

  const counted = useRef("");
  const results = shows.data && !shows.isPlaceholderData ? (shows.data.pages[0]?.events.length ?? 0) : null;
  useEffect(() => {
    if (results === null) return;
    const timer = setTimeout(() => {
      // The list was read again, with nothing new picked.
      if (counted.current === picked) return;
      counted.current = picked;
      if (names !== "") telemetry(prefs).track("filters_used", { filters: names, results });
    }, FILTERS_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [prefs, names, picked, results]);

  /** Lists what is near the person, asking for their location when the phone has not been asked. An area picked meanwhile wins. */
  const onNear = async () => {
    search.current += 1;
    const mine = search.current;
    setNear("finding");
    const found = await findNearMe(deps, nativeLocation);
    if (mine !== search.current) return;
    setNear(found.kind === "off" || found.kind === "not_found" ? found.kind : "idle");
    if (found.kind === "found") setHomeFilters((current) => ({ ...current, area: null, near: found.near }));
    if (found.kind === "blocked") void Linking.openSettings();
  };

  /**
   * Keeps a Near me that is on with the person, or ends it when we may not read their place any more, and answers with the filters of
   * the list to read again after that. Null when a pill or a filter was tapped meanwhile: that choice wins and reads its own list.
   */
  const followNear = async (): Promise<EventFilters | null> => {
    if (homeFilters.near === null) return filters;
    const [mine, pick] = [search.current, picks.current];
    const found = await findNearMeAgain(deps, nativeLocation);
    let near: HomeFilters["near"] = homeFilters.near;
    if (found.kind !== "not_found") {
      // What the last tap on the pill could not find is found now. A tap that is still looking goes on.
      setNear((shown) => (shown === "finding" ? shown : "idle"));
      near = found.kind === "found" ? found.near : null;
      setHomeFilters((current) => (current.near === null ? current : { ...current, near }));
    }
    return mine === search.current && pick === picks.current ? eventFilters({ ...homeFilters, near }) : null;
  };
  /** Ends once the read has begun: without a network it would not end before the network is back, and the pull would spin until then. */
  const refresh = async () => {
    const follow = await followNear();
    if (follow !== null) void refreshEventsList(queryClient, follow);
  };
  const onFront = useEffectEvent(async () => {
    // Every other list reads itself again on a return, once it is old (`eventsListQuery`). This does the same, later.
    if (homeFilters.near === null) return;
    const follow = await followNear();
    if (follow !== null) await queryClient.prefetchInfiniteQuery(listQuery(follow));
  });
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => state === "active" && void onFront());
    return () => subscription.remove();
  }, []);

  /** A choice that ends Near me, one the phone is still looking for too. */
  const leaveNear = (change: (current: HomeFilters) => HomeFilters) => {
    search.current += 1;
    setNear("idle");
    setHomeFilters(change);
  };

  return (
    <HomeView
      list={list}
      areas={(areas.data?.areas ?? []).filter((entry) => entry.event_count > 0)}
      filters={homeFilters}
      onChangeFilters={(next) => {
        picks.current += 1;
        setHomeFilters(next);
      }}
      onClear={() => leaveNear(clearFilters)}
      onArea={(area) => leaveNear((current) => ({ ...current, area, near: null }))}
      near={near}
      onNear={() => void onNear()}
      offline={offline}
      refreshing={pulled || (shows.isRefetching && !shows.isFetchingNextPage)}
      onRefresh={() => {
        setPulled(true);
        void refresh().finally(() => setPulled(false));
      }}
      onEndReached={() => {
        if (shows.hasNextPage && !shows.isFetchingNextPage && !shows.isFetchNextPageError) void shows.fetchNextPage();
      }}
      more={shows.isFetchingNextPage ? "loading" : shows.isFetchNextPageError ? "failed" : "idle"}
      onRetryMore={() => void shows.fetchNextPage()}
      onRetry={() => void refresh()}
      onOpenEvent={onOpenEvent}
      onSearch={onSearch}
    />
  );
}
