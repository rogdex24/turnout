import { useQuery } from "@tanstack/react-query";
import { useEffect } from "react";
import { telemetry } from "@/analytics";
import { isSaved, recordClick, savedFromEvent, useSaveEvent, useSaves } from "@/api/activity";
import { askBooked } from "@/api/booking";
import { openInApp } from "@/api/browser";
import { useEventCopy } from "@/api/eventCopy";
import { eventDetailQuery } from "@/api/events";
import { resumeReads } from "@/api/queryClient";
import { isApiError, pendingRead } from "@/model/apiError";
import { eventStarted } from "@/model/eventTime";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useHeldError } from "@/providers/useHeldError";
import { useNow } from "@/providers/useNow";
import { ReviewAction } from "@/screens/review/ReviewAction";
import { moments } from "@/ui/moments";
import { BookingAnswer } from "./BookingAnswer";
import { EventReviews } from "./EventReviews";
import { type EventDetailState, type EventReadState, EventView } from "./EventView";
import { GoingAloneAction } from "./GoingAloneAction";
import { SeriesFollow } from "./SeriesFollow";
import { ShareEventButton } from "./ShareEventButton";

export interface EventScreenProps {
  eventId: string;
  onBack: () => void;
  onSeeEvents: () => void;
  onOpenHost: (hostId: string) => void;
  /** False while the page is mounted out of sight, beside a reel. */
  active?: boolean;
}

/** One event on live data: the detail (the top of the page from the list's copy until it is in), the member's saves for the Save button, and the reviews. */
export function EventScreen({ eventId, onBack, onSeeEvents, onOpenHost, active }: EventScreenProps) {
  const api = useApi();
  const query = useQuery(eventDetailQuery(api, eventId));
  const saves = useSaves();
  const save = useSaveEvent();
  const { prefs, queryClient } = useDeps();
  const shown = query.data !== undefined;
  const gone = isApiError(query.error) && query.error.kind === "not_found";
  const listed = useEventCopy(eventId, gone);
  const event = query.data;
  const shareable = event ?? listed;
  const saved = isSaved(saves.data, eventId);
  // Read once a minute, so a page left open drops Book and Save when the event begins.
  const now = useNow(60_000);

  // The top of the funnel: counted once per event page, when the event is on screen.
  useEffect(() => {
    if (shown) telemetry(prefs).track("event_viewed", { event_id: eventId });
  }, [shown, prefs, eventId]);

  const read = useHeldError<EventReadState>(event ? { status: "ready", event } : gone ? { status: "not_found" } : pendingRead(query));
  const detail: EventDetailState =
    listed && (read.status === "loading" || read.status === "error") ? { status: "listed", event: listed, read } : read;

  return (
    <EventView
      active={active}
      detail={detail}
      onBack={onBack}
      onRetry={() => {
        resumeReads();
        void query.refetch();
      }}
      onSeeEvents={onSeeEvents}
      onOpenLink={(url) => void openInApp(url)}
      onOpenHost={onOpenHost}
      onBook={(url) => {
        telemetry(prefs).track("book_tapped", { event_id: eventId });
        moments.booked();
        // Counted on the server for the host; the browser tab opens without waiting for it.
        recordClick(api, eventId);
        void openInApp(url).then((opened) => (opened ? askBooked(api, queryClient, eventId) : undefined));
      }}
      saved={saved}
      started={event ? eventStarted(event, now) : false}
      bookingAnswer={<BookingAnswer eventId={eventId} />}
      onToggleSave={() => {
        if (!event) return;
        const next = !saved;
        if (next) moments.saved();
        telemetry(prefs).track("event_saved", { event_id: eventId, saved: next });
        save.mutate({ event: savedFromEvent(event, new Date().toISOString()), saved: next }, { onError: () => moments.error() });
      }}
      goingAloneAction={
        event ? <GoingAloneAction eventId={eventId} count={event.going_alone_count ?? 0} started={eventStarted(event, now)} /> : null
      }
      reviewAction={<ReviewAction eventId={eventId} />}
      reviews={<EventReviews eventId={eventId} eventTitle={event?.title} />}
      seriesFollow={event?.series ? <SeriesFollow seriesId={event.series.id} name={event.title} /> : null}
      shareAction={shareable ? <ShareEventButton event={shareable} /> : undefined}
    />
  );
}
