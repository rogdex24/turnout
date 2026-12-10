import { keepPreviousData, useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { useState, useSyncExternalStore } from "react";
import { areasQuery, refreshShowsList, showsListQuery } from "@/api/shows";
import { pendingRead } from "@/model/apiError";
import { dayGroups, listItems, mergePages } from "@/model/showList";
import { useDeps } from "@/providers/AppProviders";
import { useApi, useMe } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { glassBuilt } from "@/ui/glass";
import type { ProfileCheckStripProps } from "@/ui/ProfileCheckStrip";
import { useActivePlanBar } from "./activePlanBar";
import { type HomeList, HomeView } from "./HomeView";

const CLOCK_EVERY_MS = 60_000;

export interface HomeScreenProps {
  onOpenShow: (publicId: string) => void;
  /** The plan bar: one tap opens the active plan. */
  onOpenPlan: (planId: string) => void;
  /** Opens the Instagram or LinkedIn page so a handle that was turned down can be changed. */
  onChangeHandle: () => void;
}

/**
 * The Shows tab on live data: the group-eligible shows by day, the area pills from the catalogue, the handle check strip from `me`,
 * and the active plan bar from GET /plans. The bar is left out while the plans are not in, and when there is no plan that can move.
 */
export function HomeScreen({ onOpenShow, onOpenPlan, onChangeHandle }: HomeScreenProps) {
  const api = useApi();
  const { connectivity, queryClient } = useDeps();
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const now = useNow(CLOCK_EVERY_MS);
  const [area, setArea] = useState<string | null>(null);
  const me = useMe().data;
  const areas = useQuery(areasQuery(api));
  // The last area's list stays up while a new one loads, so the list and the pill row are not swapped for the loading view and reset.
  const shows = useInfiniteQuery({ ...showsListQuery(api, area), placeholderData: keepPreviousData });

  const list: HomeList = shows.data
    ? { status: "ready", items: listItems(dayGroups(mergePages(shows.data.pages), now)) }
    : pendingRead(shows);

  let strip: ProfileCheckStripProps | null = null;
  if (me?.handle.state === "pending") strip = { state: "pending" };
  if (me?.handle.state === "rejected") strip = { state: "rejected", reason: me.handle.rejectReason, onChange: onChangeHandle };

  // On iOS 26 the plan rides in the tab bar's accessory (the tabs layout), so Home docks it only elsewhere.
  const bar = useActivePlanBar(onOpenPlan);

  return (
    <HomeView
      list={list}
      areas={(areas.data?.areas ?? []).filter((entry) => entry.event_count > 0)}
      selectedArea={area}
      onSelectArea={setArea}
      strip={strip}
      plan={glassBuilt() ? null : bar}
      offline={offline}
      refreshing={shows.isRefetching && !shows.isFetchingNextPage}
      onRefresh={() => void refreshShowsList(queryClient, area)}
      onEndReached={() => {
        if (shows.hasNextPage && !shows.isFetchingNextPage && !shows.isFetchNextPageError) void shows.fetchNextPage();
      }}
      more={shows.isFetchingNextPage ? "loading" : shows.isFetchNextPageError ? "failed" : "idle"}
      onRetryMore={() => void shows.fetchNextPage()}
      onRetry={() => void refreshShowsList(queryClient, area)}
      onOpenShow={onOpenShow}
    />
  );
}
