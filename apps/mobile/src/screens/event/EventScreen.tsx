import { useQuery } from "@tanstack/react-query";
import { hostApp } from "@turnout/contract/hostLink";
import { useEffect } from "react";
import { telemetry } from "@/analytics";
import { isSaved, recordClick, savedFromEvent, useSaveEvent, useSaves } from "@/api/activity";
import { askBooked } from "@/api/booking";
import { openInApp } from "@/api/browser";
import { eventDetailQuery } from "@/api/events";
import { rsvp } from "@/copy/rsvp";
import { isApiError, pendingRead } from "@/model/apiError";
import { eventStarted, formatEventWhen } from "@/model/eventTime";
import { withFirstMessage } from "@/model/hostMessage";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { ReviewAction } from "@/screens/review/ReviewAction";
import { moments } from "@/ui/moments";
import { BookingAnswer } from "./BookingAnswer";
import { EventReviews } from "./EventReviews";
import { type EventDetailState, EventView } from "./EventView";
import { GoingAloneAction } from "./GoingAloneAction";
import { RsvpAction } from "./RsvpAction";
import { SeriesFollow } from "./SeriesFollow";
import { ShareEventButton } from "./ShareEventButton";

export interface EventScreenProps {
  eventId: string;
  onBack: () => void;
  onSeeEvents: () => void;
  onOpenHost: (hostId: string) => void;
}

/** One event on live data: the detail, the member's saves for the Save button, and the reviews. */
export function EventScreen({ eventId, onBack, onSeeEvents, onOpenHost }: EventScreenProps) {
  const api = useApi();
  const query = useQuery(eventDetailQuery(api, eventId));
  const saves = useSaves();
  const save = useSaveEvent();
  const { prefs, queryClient } = useDeps();
  const shown = query.data !== undefined;
  const saved = isSaved(saves.data, eventId);
  // Read once a minute, so a page left open drops Book and Save when the event begins.
  const now = useNow(60_000);

  // The top of the funnel: counted once per event page, when the event is on screen.
  useEffect(() => {
    if (shown) telemetry(prefs).track("event_viewed", { event_id: eventId });
  }, [shown, prefs, eventId]);

  let detail: EventDetailState;
  if (query.data) detail = { status: "ready", event: query.data };
  else if (isApiError(query.error) && query.error.kind === "not_found") detail = { status: "not_found" };
  else detail = pendingRead(query);

  /** Out to the booking page or the host's chat. Counted on the server for the host; it opens without waiting for that. */
  const leaveFor = (url: string) => {
    telemetry(prefs).track("book_tapped", { event_id: eventId });
    moments.booked();
    recordClick(api, eventId);
    return openInApp(url);
  };
  const event = query.data;
  const chat = hostApp(event?.ticket_url);

  return (
    <EventView
      detail={detail}
      onBack={onBack}
      onRetry={() => void query.refetch()}
      onSeeEvents={onSeeEvents}
      onOpenLink={(url) => void openInApp(url)}
      onOpenHost={onOpenHost}
      onBook={(url) => void leaveFor(url).then((opened) => (opened ? askBooked(api, queryClient, eventId) : undefined))}
      saved={saved}
      started={query.data ? eventStarted(query.data, now) : false}
      bookingAnswer={<BookingAnswer eventId={eventId} />}
      rsvpAction={
        event && chat ? (
          <RsvpAction
            eventId={eventId}
            app={chat}
            host={event.organiser?.name ?? null}
            onMessage={() => {
              const text = rsvp.firstMessage(event.title, formatEventWhen(event.starts_at_local));
              void leaveFor(withFirstMessage(event.ticket_url, text));
            }}
          />
        ) : undefined
      }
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
