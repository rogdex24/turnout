import { useQuery } from "@tanstack/react-query";
import { Share } from "react-native";
import { openInApp, openMap } from "@/api/browser";
import { appLinkHost } from "@/api/nativeIntent";
import { placeCopy, placeQuery } from "@/api/places";
import { resumeReads } from "@/api/queryClient";
import { places as copy } from "@/copy/places";
import { isApiError, pendingRead } from "@/model/apiError";
import { eventStarted } from "@/model/eventTime";
import { placeShareUrl } from "@/model/linking";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useHeldError } from "@/providers/useHeldError";
import { useNow } from "@/providers/useNow";
import { type PlaceState, PlaceView } from "./PlaceView";

export interface PlaceScreenProps {
  slug: string;
  onBack: () => void;
  onSeePlaces: () => void;
  onOpenEvent: (eventId: string) => void;
}

/** One place on live data: the top of the page from the list's copy until the rest is in. */
export function PlaceScreen({ slug, onBack, onSeePlaces, onOpenEvent }: PlaceScreenProps) {
  const { queryClient } = useDeps();
  const now = useNow(60_000);
  const query = useQuery(placeQuery(useApi(), slug));
  // Taken back by the operator: the saved copy must not outlive it.
  const gone = isApiError(query.error) && query.error.kind === "not_found";
  const place = gone ? undefined : query.data;
  const listed = gone ? undefined : placeCopy(queryClient, slug);

  const read = useHeldError<Exclude<PlaceState, { status: "listed" }>>(
    gone
      ? { status: "not_found" }
      : place
        ? // A page read before, or offline, can hold an event that has begun since.
          { status: "ready", place: { ...place, nearby: place.nearby.filter((event) => !eventStarted(event, now)) } }
        : pendingRead(query),
  );
  const state: PlaceState =
    listed && (read.status === "loading" || read.status === "error") ? { status: "listed", place: listed, read } : read;

  return (
    <PlaceView
      state={state}
      onBack={onBack}
      onRetry={() => {
        resumeReads();
        void query.refetch();
      }}
      onSeePlaces={onSeePlaces}
      onShare={() => {
        const shown = place ?? listed;
        if (!shown) return;
        const url = placeShareUrl(shown.slug, appLinkHost(), shown.url);
        void Share.share({ message: copy.shareMessage(shown.name, url) }).catch(() => undefined);
      }}
      onDirections={(point, name) => void openMap(point, name)}
      onOpenLink={(url) => void openInApp(url)}
      onOpenEvent={onOpenEvent}
    />
  );
}
