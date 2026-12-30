import { useQuery } from "@tanstack/react-query";
import { useEffect, useEffectEvent, useState, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { nativeLocation } from "@/api/locationNative";
import { placesQuery } from "@/api/places";
import { resumeReads } from "@/api/queryClient";
import { pendingRead } from "@/model/apiError";
import { kmTo } from "@/model/distance";
import type { NearPlace } from "@/model/homeFilters";
import { inOrder, placeOrder } from "@/model/places";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { findNearMeAgain } from "@/providers/location";
import { useHeldError } from "@/providers/useHeldError";
import { PlacesView } from "./PlacesView";

/** The cards wait this long for the phone to say where it is, then come in the server's order. */
export const NEAR_WAIT_MS = 1_200;

export interface PlacesScreenProps {
  onBack: () => void;
  onOpenPlace: (slug: string) => void;
  onSeeEvents: () => void;
}

/** The places on live data. The nearest come first for someone who has said yes to location. This screen never asks. */
export function PlacesScreen({ onBack, onOpenPlace, onSeeEvents }: PlacesScreenProps) {
  const { connectivity, prefs } = useDeps();
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const query = useQuery(placesQuery(useApi()));

  /** Undefined until the phone has answered, or has taken too long to. */
  const [near, setNear] = useState<NearPlace | null>();
  useEffect(() => {
    // The first answer stands. One that comes after the wait would move cards that have been seen.
    const settle = (place: NearPlace | null) => setNear((current) => (current === undefined ? place : current));
    const timer = setTimeout(() => settle(null), NEAR_WAIT_MS);
    void findNearMeAgain({ prefs }, nativeLocation).then((found) => settle(found.kind === "found" ? found.near : null));
    return () => clearTimeout(timer);
  }, [prefs]);
  // The yes can be taken back in the phone's settings. The distances go then, and the cards stay where they are.
  const onFront = useEffectEvent(async () => {
    if (near && (await findNearMeAgain({ prefs }, nativeLocation)).kind === "blocked") setNear(null);
  });
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (next) => next === "active" && void onFront());
    return () => subscription.remove();
  }, []);

  const [order, setOrder] = useState<string[] | null>(null);
  if (order === null && near !== undefined && query.data) setOrder(placeOrder(query.data, near));

  const ready = query.data && order !== null;
  return (
    <PlacesView
      state={useHeldError(
        ready
          ? { status: "ready" as const, places: inOrder(query.data, order) }
          : query.data
            ? { status: "loading" as const }
            : pendingRead(query),
      )}
      distance={(place) => kmTo(near?.exact ? near : null, place)}
      offline={offline}
      onBack={onBack}
      onOpenPlace={onOpenPlace}
      onSeeEvents={onSeeEvents}
      onRetry={() => {
        resumeReads();
        void query.refetch();
      }}
    />
  );
}
