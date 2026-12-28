import { useQuery } from "@tanstack/react-query";
import { editionTitle } from "@turnout/contract/editions";
import { useEffect, useEffectEvent, useSyncExternalStore } from "react";
import { Share } from "react-native";
import { telemetry } from "@/analytics";
import { editionQuery } from "@/api/editions";
import { appLinkHost } from "@/api/nativeIntent";
import { resumeReads } from "@/api/queryClient";
import { picks as copy } from "@/copy/picks";
import { isApiError, pendingRead } from "@/model/apiError";
import { itemsToCome } from "@/model/editions";
import { picksShareUrl } from "@/model/linking";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useHeldError } from "@/providers/useHeldError";
import { useNow } from "@/providers/useNow";
import { type PicksState, PicksView } from "./PicksView";

export interface PicksScreenProps {
  slug: string;
  onBack: () => void;
  onOpenEvent: (eventId: string) => void;
  onSeeEvents: () => void;
}

/** An edition of picks on live data. The saved copy opens it offline. */
export function PicksScreen({ slug, onBack, onOpenEvent, onSeeEvents }: PicksScreenProps) {
  const { connectivity, prefs, queryClient } = useDeps();
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const now = useNow(60_000);
  const query = useQuery(editionQuery(useApi(), queryClient, slug));
  const edition = query.data;
  const items = edition ? itemsToCome(edition, now) : [];

  const kind = edition?.kind ?? null;
  const countOpen = useEffectEvent((opened: NonNullable<typeof kind>) => {
    telemetry(prefs).track("edition_opened", { slug, kind: opened });
  });
  useEffect(() => {
    if (kind !== null) countOpen(kind);
  }, [kind]);

  let state: PicksState;
  // Taken back by the operator: the saved copy must not outlive it.
  if (isApiError(query.error) && query.error.kind === "not_found") state = { status: "not_found" };
  else if (edition) state = items.length > 0 ? { status: "ready", edition, items } : { status: "over" };
  else state = pendingRead(query);

  return (
    <PicksView
      state={useHeldError(state)}
      offline={offline}
      onBack={onBack}
      onOpenEvent={onOpenEvent}
      onSeeEvents={onSeeEvents}
      onShare={() => {
        if (!edition) return;
        const url = picksShareUrl(edition.slug, appLinkHost(), edition.url);
        void Share.share({ message: copy.shareMessage(editionTitle(edition, items.length), url) }).catch(() => undefined);
      }}
      onRetry={() => {
        resumeReads();
        void query.refetch();
      }}
    />
  );
}
