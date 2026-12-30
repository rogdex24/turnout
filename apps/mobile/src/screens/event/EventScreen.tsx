import { useIsRestoring, useQuery } from "@tanstack/react-query";
import type { AppViewSource } from "@turnout/contract/app/stats";
import { breakOn } from "@turnout/contract/holidays";
import { hostApp } from "@turnout/contract/hostLink";
import { useEffect, useEffectEvent, useState } from "react";
import { telemetry } from "@/analytics";
import { changeOf, isSaved, recordClick, savedFromEvent, useSaveEvent, useSaves } from "@/api/activity";
import { askBooked, bookingQuery } from "@/api/booking";
import { openInApp, openMap } from "@/api/browser";
import { useEventCopy } from "@/api/eventCopy";
import { eventDetailQuery } from "@/api/events";
import { resumeReads } from "@/api/queryClient";
import { event as copy } from "@/copy/event";
import { holiday as holidayCopy } from "@/copy/holiday";
import { rsvp } from "@/copy/rsvp";
import { isApiError, pendingRead } from "@/model/apiError";
import { eventStarted, formatEventWhen } from "@/model/eventTime";
import { withFirstMessage } from "@/model/hostMessage";
import { daysSince, isEventDay } from "@/model/planTime";
import { useDeps } from "@/providers/AppProviders";
import { useApi, useSessionState } from "@/providers/hooks";
import { useHeldError } from "@/providers/useHeldError";
import { useNow } from "@/providers/useNow";
import { ReviewAction } from "@/screens/review/ReviewAction";
import { moments } from "@/ui/moments";
import { BookingAnswer } from "./BookingAnswer";
import { EventReviews } from "./EventReviews";
import { type EventDetailState, type EventReadState, EventView } from "./EventView";
import { GettingHome } from "./GettingHome";
import { GoingAloneAction } from "./GoingAloneAction";
import { LeaveTime } from "./LeaveTime";
import { RsvpAction } from "./RsvpAction";
import { SeriesFollow } from "./SeriesFollow";
import { ShareEventButton } from "./ShareEventButton";

export interface EventScreenProps {
  /** The event's id, or its slug when a link opened the page. */
  eventId: string;
  /** Where the person came from, for the counts. */
  from: AppViewSource;
  /** A notice said that the event moved or is called off, so what this phone holds of it is old. */
  changed?: boolean;
  /** False while the page only waits beside a reel: the person has not opened it, so it counts nothing yet. */
  open?: boolean;
  onBack: () => void;
  onSeeEvents: () => void;
  onOpenHost: (hostId: string) => void;
}

/** One event on live data: the detail (the top of the page from the list's copy until it is in), the member's saves for the Save button, and the reviews. */
export function EventScreen({ eventId, from, changed = false, open = true, onBack, onSeeEvents, onOpenHost }: EventScreenProps) {
  const api = useApi();
  const query = useQuery(eventDetailQuery(api, eventId));
  const saves = useSaves();
  const save = useSaveEvent();
  const session = useSessionState();
  const { prefs, queryClient, stats } = useDeps();
  // The notice says there is news, so the page waits for both reads: a note that came late would move Book under the finger, and a copy from
  // before an event was called off would still offer Book.
  const [waiting, setWaiting] = useState(changed);
  // After a cold start nothing is read until the cache on disk and the session are in.
  const starting = useIsRestoring() || session.status === "loading";
  if (waiting && !starting && !saves.isFetching && !query.isFetching) setWaiting(false);
  const gone = isApiError(query.error) && query.error.kind === "not_found";
  const listed = useEventCopy(eventId, gone);
  const event = query.data;
  const calledOff = event?.status === "called_off";
  const shareable = event ?? listed;
  const id = event?.id ?? null;
  // The server's own id, from the list's copy until the detail is in. What a member does and what they said are kept under it, and the
  // member's routes take nothing else.
  const memberId = shareable?.id ?? null;
  const saved = memberId !== null && isSaved(saves.data, memberId);
  // Read once a minute, so a page left open drops Book and Save when the event begins.
  const now = useNow(60_000);
  const started = event ? eventStarted(event, now) : false;

  // The top of the funnel: counted once each time the page is opened, when the event is on screen.
  const viewed = open && !waiting && !calledOff ? id : null;
  const hostId = query.data?.organiser?.id ?? null;
  const countView = useEffectEvent((seen: string) => {
    stats.view("event", seen, from);
    telemetry(prefs).track("event_viewed", { event_id: seen, host_id: hostId, from });
  });
  useEffect(() => {
    if (viewed !== null) countView(viewed);
  }, [viewed]);

  const read = useHeldError<EventReadState>(
    event && waiting ? { status: "loading" } : event ? { status: "ready", event } : gone ? { status: "not_found" } : pendingRead(query),
  );
  const detail: EventDetailState =
    listed && (read.status === "loading" || read.status === "error") ? { status: "listed", event: listed, read } : read;

  /** Out to the booking page or the host's chat. Counted on the server for the host; it opens without waiting for that. */
  const leaveFor = async (url: string) => {
    if (id === null) return false;
    telemetry(prefs).track("book_tapped", { event_id: id, host_id: hostId, from });
    moments.booked();
    recordClick(api, id);
    return openInApp(url);
  };
  const chat = hostApp(event?.ticket_url);
  const booking = useQuery({
    ...bookingQuery(api, id ?? ""),
    enabled: session.status === "signed_in" && id !== null && chat === null && !calledOff && !started,
  });
  const holiday = event ? breakOn(event.starts_at_local.slice(0, 10), now) : null;

  return (
    <EventView
      active={open}
      detail={detail}
      onBack={onBack}
      onRetry={() => {
        resumeReads();
        void query.refetch();
      }}
      onSeeEvents={onSeeEvents}
      onOpenLink={(url) => void openInApp(url)}
      onOpenHost={onOpenHost}
      onBook={(url) => void leaveFor(url).then((opened) => (opened && id !== null ? askBooked(api, queryClient, id) : undefined))}
      saved={saved}
      started={started}
      today={event ? isEventDay(event, now) : false}
      change={event ? changeOf(saves.data, event.id) : null}
      holiday={holiday && holidayCopy.during(holiday.name, chat !== null || Boolean(event?.organiser?.instagram))}
      checked={event?.checked_at && !started ? copy.checked(daysSince(event.checked_at, now)) : null}
      bookingAnswer={memberId === null ? null : <BookingAnswer eventId={memberId} />}
      booked={session.status === "loading" || booking.isLoading || booking.data?.state === "booked"}
      rsvpAction={
        event && chat ? (
          <RsvpAction
            eventId={event.id}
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
        if (!event) return;
        const next = !saved;
        if (next) moments.saved();
        telemetry(prefs).track("event_saved", { event_id: event.id, saved: next });
        save.mutate({ event: savedFromEvent(event, new Date().toISOString()), saved: next }, { onError: () => moments.error() });
      }}
      leaveTime={event && open && !gone ? <LeaveTime event={event} /> : null}
      gettingHome={
        event ? (
          <GettingHome
            event={event}
            now={now}
            onDirections={(point) => void openMap(point, event.venue.name ?? event.title)}
            onOpenLink={(url) => void openInApp(url)}
          />
        ) : null
      }
      goingAloneAction={event ? <GoingAloneAction eventId={event.id} count={event.going_alone_count ?? 0} started={started} /> : null}
      reviewAction={memberId === null ? null : <ReviewAction eventId={memberId} />}
      reviews={memberId === null ? null : <EventReviews eventId={memberId} eventTitle={event?.title} />}
      seriesFollow={event?.series ? <SeriesFollow seriesId={event.series.id} name={event.title} /> : null}
      shareAction={shareable && !calledOff ? <ShareEventButton event={shareable} /> : undefined}
    />
  );
}
