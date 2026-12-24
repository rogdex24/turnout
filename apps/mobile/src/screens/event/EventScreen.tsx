import { useQuery } from "@tanstack/react-query";
import type { AppViewSource } from "@turnout/contract/app/stats";
import { useEffect, useEffectEvent } from "react";
import { telemetry } from "@/analytics";
import { isSaved, recordClick, savedFromEvent, useSaveEvent, useSaves } from "@/api/activity";
import { askBooked } from "@/api/booking";
import { openInApp } from "@/api/browser";
import { eventDetailQuery } from "@/api/events";
import { isApiError, pendingRead } from "@/model/apiError";
import { eventStarted } from "@/model/eventTime";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { ReviewAction } from "@/screens/review/ReviewAction";
import { moments } from "@/ui/moments";
import { BookingAnswer } from "./BookingAnswer";
import { EventReviews } from "./EventReviews";
import { type EventDetailState, EventView } from "./EventView";
import { GoingAloneAction } from "./GoingAloneAction";
import { SeriesFollow } from "./SeriesFollow";
import { ShareEventButton } from "./ShareEventButton";

export interface EventScreenProps {
  /** The event's id, or its slug when a link opened the page. */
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
  const { prefs, queryClient, stats } = useDeps();
  // The server's own id. What a member does and what they said are kept under it, and the member's routes take nothing else.
  const id = query.data?.id ?? null;
  const saved = id !== null && isSaved(saves.data, id);
  // Read once a minute, so a page left open drops Book and Save when the event begins.
  const now = useNow(60_000);

  // The top of the funnel: counted once each time the page is opened, when the event is on screen.
  const viewed = open ? id : null;
  const hostId = query.data?.organiser?.id ?? null;
  const countView = useEffectEvent((seen: string) => {
    stats.view("event", seen, from);
    telemetry(prefs).track("event_viewed", { event_id: seen, host_id: hostId, from });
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
      onOpenLink={(url) => void openInApp(url)}
      onOpenHost={onOpenHost}
      onBook={(url) => {
        if (id === null) return;
        telemetry(prefs).track("book_tapped", { event_id: id, host_id: hostId, from });
        moments.booked();
        // Counted on the server for the host; the browser tab opens without waiting for it.
        recordClick(api, id);
        void openInApp(url).then((opened) => (opened ? askBooked(api, queryClient, id) : undefined));
      }}
      saved={saved}
      started={query.data ? eventStarted(query.data, now) : false}
      bookingAnswer={id === null ? null : <BookingAnswer eventId={id} />}
      onToggleSave={() => {
        if (!query.data) return;
        const next = !saved;
        if (next) moments.saved();
        telemetry(prefs).track("event_saved", { event_id: query.data.id, saved: next });
        save.mutate({ event: savedFromEvent(query.data, new Date().toISOString()), saved: next }, { onError: () => moments.error() });
      }}
      goingAloneAction={
        query.data ? (
          <GoingAloneAction eventId={query.data.id} count={query.data.going_alone_count ?? 0} started={eventStarted(query.data, now)} />
        ) : null
      }
      reviewAction={id === null ? null : <ReviewAction eventId={id} />}
      reviews={id === null ? null : <EventReviews eventId={id} eventTitle={query.data?.title} />}
      seriesFollow={query.data?.series ? <SeriesFollow seriesId={query.data.series.id} name={query.data.title} /> : null}
      shareAction={query.data ? <ShareEventButton event={query.data} /> : undefined}
    />
  );
}
