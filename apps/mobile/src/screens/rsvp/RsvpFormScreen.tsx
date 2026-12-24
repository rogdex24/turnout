import { useMutation, useQuery } from "@tanstack/react-query";
import { hostApp } from "@turnout/contract/hostLink";
import { normalizeHandle } from "@turnout/contract/profile";
import { useState } from "react";
import { telemetry } from "@/analytics";
import { eventDetailQuery } from "@/api/events";
import { meQuery } from "@/api/me";
import { comingMutation, rsvpQuery } from "@/api/rsvp";
import { isApiError, pendingRead } from "@/model/apiError";
import { eventStarted, formatEventWhen } from "@/model/eventTime";
import { useDeps } from "@/providers/AppProviders";
import { useNow } from "@/providers/useNow";
import { moments } from "@/ui/moments";
import { type RsvpFormState, RsvpFormView } from "./RsvpFormView";

export interface RsvpFormScreenProps {
  eventId: string;
  onBack: () => void;
  onSeeEvents: () => void;
}

/** "I'm coming" on live data. Saying either answer saves it and goes back to the event page, which shows it. */
export function RsvpFormScreen({ eventId, onBack, onSeeEvents }: RsvpFormScreenProps) {
  const { api, queryClient, prefs, connectivity } = useDeps();
  const event = useQuery(eventDetailQuery(api, eventId));
  const me = useQuery(meQuery(api, connectivity));
  const mine = useQuery(rsvpQuery(api, eventId));
  const now = useNow(60_000);
  // What the member typed; null until they do, so the field starts from the name they gave before.
  const [typed, setTyped] = useState<string | null>(null);
  const [badHandle, setBadHandle] = useState(false);
  const save = useMutation(comingMutation(api, queryClient, eventId));
  const instagram = typed ?? mine.data?.rsvp?.instagram ?? "";

  const answer = (share: boolean) => {
    const text = instagram.trim();
    const handle = share && text ? normalizeHandle("instagram", text) : null;
    if (share && text && handle === null) {
      moments.error();
      setBadHandle(true);
      return;
    }
    // "No" may be the answer to that message, and it would hide a failed save.
    setBadHandle(false);
    save.mutate(share ? { share, ...(handle ? { instagram: handle } : {}) } : { share }, {
      onSuccess: () => {
        moments.saved();
        telemetry(prefs).track("coming_set", { event_id: eventId, coming: true, shared: share });
        onBack();
      },
      onError: () => moments.error(),
    });
  };

  const isGone = (error: unknown) => isApiError(error) && error.kind === "not_found";
  let state: RsvpFormState;
  if ([event.error, mine.error, save.error].some(isGone)) {
    state = { kind: "gone" };
  } else if (event.data && me.data && mine.data) {
    const closed =
      (isApiError(save.error) && save.error.status === 409) || hostApp(event.data.ticket_url) === null || eventStarted(event.data, now);
    state = closed
      ? { kind: "closed" }
      : {
          kind: "form",
          title: event.data.title,
          when: formatEventWhen(event.data.starts_at_local),
          host: event.data.organiser?.name ?? null,
          firstName: me.data.profile.firstName,
          phoneLast4: me.data.phoneLast4,
          instagram,
          saving: save.isPending ? (save.variables.share ? "share" : "dontShare") : null,
          problem: badHandle ? "badHandle" : save.isError ? "failed" : null,
        };
  } else {
    const missing = [event, me, mine].filter((query) => query.data === undefined);
    const failed = missing.map(pendingRead).find((read) => read.status === "error");
    state = failed
      ? { kind: "error", error: failed.kind, onRetry: () => missing.forEach((query) => void query.refetch()) }
      : { kind: "loading" };
  }

  return (
    <RsvpFormView
      state={state}
      onInstagram={(value) => {
        setTyped(value);
        setBadHandle(false);
      }}
      onAnswer={answer}
      onBack={onBack}
      onSeeEvents={onSeeEvents}
    />
  );
}
