import { useQuery } from "@tanstack/react-query";
import { PLACES_MIN } from "@turnout/contract/places";
import { useEffect, useEffectEvent, useRef, useState, useSyncExternalStore } from "react";
import { AppState, Linking } from "react-native";
import { telemetry } from "@/analytics";
import { currentEditionsQuery } from "@/api/editions";
import { homeEventsQuery } from "@/api/events";
import { nativeLocation } from "@/api/locationNative";
import { placesQuery } from "@/api/places";
import { homeKept, keepHome } from "@/api/prefs";
import { resumeReads } from "@/api/queryClient";
import { pendingRead } from "@/model/apiError";
import { istDate } from "@/model/eventList";
import { ANYTHING, countOf, filterNames, type HomeFilters, type Kept, openingFilters, THIS_WEEKEND, upcoming } from "@/model/homeFilters";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { findNearMe, findNearMeAgain } from "@/providers/location";
import { useHeldError } from "@/providers/useHeldError";
import { useNow } from "@/providers/useNow";
import { type HomeList, HomeView, type HomeViewProps } from "./HomeView";

const CLOCK_EVERY_MS = 60_000;
/** A choice of filters counts as used once it has stood this long. */
export const FILTERS_SETTLE_MS = 1_000;

export interface HomeScreenProps {
  onOpenEvent: (eventId: string) => void;
  onOpenPicks: (slug: string) => void;
  onOpenPlaces: () => void;
  onSearch: () => void;
}

/** The Events tab on live data. The whole list is read once and filtered on the phone (`homeEventsQuery`). */
export function HomeScreen({ onOpenEvent, onOpenPicks, onOpenPlaces, onSearch }: HomeScreenProps) {
  const deps = useDeps();
  const { connectivity, prefs } = deps;
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const now = useNow(CLOCK_EVERY_MS);
  const today = istDate(now);
  const api = useApi();
  const query = useQuery(homeEventsQuery(api));
  // The picks and the places stand beside the list and never hold it up: loading and failed both read as none.
  const editions = useQuery(currentEditionsQuery(api));
  const places = useQuery(placesQuery(api));
  const events = query.data ? upcoming(query.data, now) : null;

  const [kept, setKept] = useState(() => homeKept(prefs));
  // For the day, like a choice: an area picked today is a question of today, and tomorrow Home opens on it.
  const [remembered, setRemembered] = useState({ day: today, kept });
  if (remembered.day !== today) setRemembered({ day: today, kept });
  /** What the person picked, for the day they picked it on: "today" means another day tomorrow. */
  const [chosen, setChosen] = useState<{ day: string; filters: HomeFilters } | null>(null);
  const work = (): { on: string; opening: HomeViewProps["opening"]; fresh: HomeFilters } => ({
    on: openedOn,
    // Until there is a list to count, it says the weekend, which is what it nearly always opens on.
    opening: events ? openingFilters(events, kept, now) : { filters: { ...THIS_WEEKEND, ...kept }, few: null },
    fresh: events ? openingFilters(events, ANYTHING, now).filters : THIS_WEEKEND,
  });
  // Home's own choice is made when the list, the day or what is kept changes, not on each minute, so the list never widens under a thumb.
  const openedOn = `${today} ${query.dataUpdatedAt} ${JSON.stringify(kept)}`;
  const [own, setOwn] = useState(work);
  if (own.on !== openedOn) setOwn(work());
  const filters = chosen?.day === today ? chosen.filters : own.opening.filters;

  const state = useHeldError<HomeList>(events ? { status: "ready", events } : pendingRead(query));

  const picked = chosen?.day === today ? JSON.stringify({ ...filters, near: filters.near !== null }) : null;
  const countUse = useEffectEvent(() => {
    const names = filterNames(filters).join(",");
    if (events && names !== "") telemetry(prefs).track("filters_used", { filters: names, results: countOf(events, filters, now) });
  });
  useEffect(() => {
    if (picked === null) return;
    const timer = setTimeout(countUse, FILTERS_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [picked]);

  const [near, setNear] = useState<HomeViewProps["near"]>("idle");
  const search = useRef(0);
  /** Finds the person for a tap on Near me, asking for their location when the phone has not been asked. */
  const onFindNear = async () => {
    search.current += 1;
    const mine = search.current;
    setNear("finding");
    const found = await findNearMe(deps, nativeLocation);
    if (mine !== search.current) return null;
    setNear(found.kind === "off" || found.kind === "not_found" ? found.kind : "idle");
    if (found.kind === "blocked") void Linking.openSettings();
    return found.kind === "found" ? found.near : null;
  };
  const leaveNear = () => {
    search.current += 1;
    setNear("idle");
  };
  /** Keeps a Near me that is on with the person, or ends it when we may not read their place any more. */
  const followNear = async () => {
    const found = await findNearMeAgain(deps, nativeLocation);
    if (found.kind === "not_found") return;
    const place = found.kind === "found" ? found.near : null;
    setChosen((current) => (current?.filters.near ? { ...current, filters: { ...current.filters, near: place } } : current));
  };
  const onFront = useEffectEvent(() => {
    if (filters.near !== null) void followNear();
  });
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => next === "active" && onFront());
    return () => subscription.remove();
  }, []);

  const choose = (next: HomeFilters, keep: Partial<Kept>) => {
    setChosen({ day: today, filters: next });
    if (Object.keys(keep).length > 0) {
      const all = { ...kept, ...keep };
      keepHome(prefs, all);
      setKept(all);
    }
    // The permission can have been taken back while the sheet was open.
    if (next.near !== null) void followNear();
  };

  /** A pull that is still going on. It ends when the read stops for any reason, so one that resumes later does not spin. */
  const [pulled, setPulled] = useState(false);
  // The picks are part of a pull until they fail once: their retries must not keep it going.
  const readingPicks = editions.fetchStatus === "fetching" && editions.failureCount === 0;
  const refreshing = pulled && (query.fetchStatus === "fetching" || readingPicks);
  if (pulled && !refreshing) setPulled(false);

  const read = () => {
    resumeReads();
    void query.refetch();
    void editions.refetch();
    void places.refetch();
  };
  return (
    <HomeView
      list={state}
      editions={editions.data}
      places={places.data && places.data.length >= PLACES_MIN}
      now={now}
      filters={filters}
      opening={own.opening}
      remembered={remembered.kept}
      fresh={own.fresh}
      onChangeFilters={choose}
      onReset={() => setChosen(null)}
      near={near}
      onFindNear={onFindNear}
      onLeaveNear={leaveNear}
      offline={offline}
      refreshing={refreshing}
      onRefresh={() => {
        if (filters.near !== null) void followNear();
        void query.refetch();
        void editions.refetch();
        void places.refetch();
        setPulled(true);
      }}
      onRetry={read}
      onOpenEvent={onOpenEvent}
      onOpenPicks={onOpenPicks}
      onOpenPlaces={onOpenPlaces}
      onSearch={onSearch}
    />
  );
}
