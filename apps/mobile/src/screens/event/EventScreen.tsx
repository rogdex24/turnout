import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { Linking } from "react-native";
import { telemetry } from "@/analytics";
import { eventDetailQuery } from "@/api/events";
import { isApiError, pendingRead } from "@/model/apiError";
import { safeWebUrl } from "@/model/externalLink";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { type EventDetailState, EventView } from "./EventView";

export interface EventScreenProps {
  publicId: string;
  onBack: () => void;
  onSeeEvents: () => void;
}

/** Hands a web address to the browser. A link that is not http or https never leaves the app. */
function openInBrowser(url: string) {
  const safe = safeWebUrl(url);
  if (safe) void Linking.openURL(safe).catch(() => undefined);
}

/** One show on live data. */
export function EventScreen({ publicId, onBack, onSeeEvents }: EventScreenProps) {
  const api = useApi();
  const query = useQuery(eventDetailQuery(api, publicId));
  const { prefs } = useDeps();
  const shown = query.data !== undefined;

  // The top of the funnel: counted once per show page, when the show is on screen.
  useEffect(() => {
    if (shown) telemetry(prefs).track("event_viewed", { event_id: publicId });
  }, [shown, prefs, publicId]);

  let detail: EventDetailState;
  if (query.data) detail = { status: "ready", show: query.data };
  else if (isApiError(query.error) && query.error.kind === "not_found") detail = { status: "not_found" };
  else detail = pendingRead(query);

  return (
    <EventView
      detail={detail}
      onBack={onBack}
      onRetry={() => void query.refetch()}
      onSeeEvents={onSeeEvents}
      onOpenLink={openInBrowser}
      onBuy={(url) => {
        telemetry(prefs).track("book_tapped", { event_id: publicId });
        openInBrowser(url);
      }}
    />
  );
}
