import { useQuery } from "@tanstack/react-query";
import type { AppViewSource } from "@turnout/contract/app/stats";
import { useEffect, useEffectEvent } from "react";
import { telemetry } from "@/analytics";
import { isSaved, recordClick, savedFromEvent, useSaveEvent, useSaves } from "@/api/activity";
import { eventDetailQuery } from "@/api/events";
import { isApiError, pendingRead } from "@/model/apiError";
import { eventStarted } from "@/model/eventTime";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { ReviewAction } from "@/screens/review/ReviewAction";
import { moments } from "@/ui/moments";
import { openInBrowser } from "@/ui/openInBrowser";
import { EventReviews } from "./EventReviews";
import { type EventDetailState, EventView } from "./EventView";
import { GoingAloneAction } from "./GoingAloneAction";
import { SeriesFollow } from "./SeriesFollow";
import { ShareEventButton } from "./ShareEventButton";

export interface EventScreenProps {
  eventId: string;
  /** Where the person came from, for the counts. */
  from: AppViewSource;
  /** False while the page only waits beside a reel: the person has not opened it, so it counts nothing yet. */
  open?: boolean;
  onBack: () => void;
  onSeeEvents: () => void;
  onOpenHost: (hostId: string) => void;
}

/** One event on live data: the detail, the member's saves for the Save button, and the reviews. */
export function EventScreen({ eventId, from, open = true, onBack, onSeeEvents, onOpenHost }: EventScreenProps) {
  const api = useApi();
  const query = useQuery(eventDetailQuery(api, eventId));
  const saves = useSaves();
  const save = useSaveEvent();
  const { prefs, stats } = useDeps();
  const saved = isSaved(saves.data, eventId);
  // Read once a minute, so a page left open drops Book and Save when the event begins.
  const now = useNow(60_000);

  // The top of the funnel: counted once each time the page is opened, when the event is on screen. The server's own id is sent, since
  // a link may name the event by its slug.
  const viewed = open ? (query.data?.id ?? null) : null;
  const hostId = query.data?.organiser?.id ?? null;
  const countView = useEffectEvent((id: string) => {
    stats.view("event", id, from);
    telemetry(prefs).track("event_viewed", { event_id: id, host_id: hostId, from });
  });
  useEffect(() => {
    if (viewed !== null) countView(viewed);
  }, [viewed]);

  let detail: EventDetailState;
  if (query.data) detail = { status: "ready", event: query.data };
  else if (isApiError(query.error) && query.error.kind === "not_found") detail = { status: "not_found" };
  else detail = pendingRead(query);

  return (
    <EventView
      detail={detail}
      onBack={onBack}
      onRetry={() => void query.refetch()}
      onSeeEvents={onSeeEvents}
      onOpenLink={openInBrowser}
      onOpenHost={onOpenHost}
      onBook={(url) => {
        telemetry(prefs).track("book_tapped", { event_id: query.data?.id ?? eventId, host_id: hostId, from });
        moments.booked();
        // Counted on the server for the host; the browser opens without waiting for it.
        recordClick(api, query.data?.id ?? eventId);
        openInBrowser(url, { referral: true });
      }}
      saved={saved}
      started={query.data ? eventStarted(query.data, now) : false}
      onToggleSave={() => {
        if (!query.data) return;
        const next = !saved;
        if (next) moments.saved();
        telemetry(prefs).track("event_saved", { event_id: eventId, saved: next });
        save.mutate({ event: savedFromEvent(query.data, new Date().toISOString()), saved: next }, { onError: () => moments.error() });
      }}
      goingAloneAction={
        query.data ? (
          <GoingAloneAction eventId={eventId} count={query.data.going_alone_count ?? 0} started={eventStarted(query.data, now)} />
        ) : null
      }
      reviewAction={<ReviewAction eventId={eventId} />}
      reviews={<EventReviews eventId={eventId} eventTitle={query.data?.title} />}
      seriesFollow={query.data?.series ? <SeriesFollow seriesId={query.data.series.id} name={query.data.title} /> : null}
      shareAction={query.data ? <ShareEventButton event={query.data} /> : undefined}
    />
  );
}
