import { useMutation, useQuery } from "@tanstack/react-query";
import type { RsvpResponse } from "@turnout/contract/app/rsvp";
import type { HostApp } from "@turnout/contract/hostLink";
import { useRouter } from "expo-router";
import { ArrowSquareOut } from "phosphor-react-native";
import { View } from "react-native";
import { telemetry } from "@/analytics";
import { notComingMutation, rsvpQuery } from "@/api/rsvp";
import { rsvp as copy } from "@/copy/rsvp";
import { useDeps } from "@/providers/AppProviders";
import { useSessionState } from "@/providers/hooks";
import { moments } from "@/ui/moments";
import { Button } from "@/ui/primitives/Button";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";

export interface RsvpActionViewProps {
  /** Where the host is reached. */
  app: HostApp;
  host: string | null;
  /** The member's answer: null when they have not said they are coming, undefined when it could not be read. */
  mine: RsvpResponse["rsvp"] | undefined;
  /** Taking it back is being saved. */
  leaving?: boolean;
  /** Taking it back did not save. */
  failed?: boolean;
  /** "I'm coming", and the same form again to change what is shared. */
  onForm: () => void;
  onMessage: () => void;
  onCantCome: () => void;
}

/** In Book's place when the host has no booking page: "I'm coming", then the way to message the host. */
export function RsvpActionView({ app, host, mine, leaving = false, failed = false, onForm, onMessage, onCantCome }: RsvpActionViewProps) {
  const message = (
    <Button
      title={copy.open(app)}
      accessibilityLabel={copy.openLabel(app, host)}
      icon={ArrowSquareOut}
      onPress={onMessage}
      testID="event-message-host"
    />
  );
  return (
    <View className="gap-2.5" testID="rsvp-action">
      {mine ? (
        <>
          <View className="gap-0.5">
            <Text variant="title" accessibilityLiveRegion="polite">
              {copy.coming}
            </Text>
            <Text variant="body">{mine.passed ? copy.passed(host) : mine.shared ? copy.shared(host) : copy.notShared(host, app)}</Text>
            <Text variant="meta" className="text-muted">
              {copy.notBooked(host)}
            </Text>
          </View>
          {message}
          <View className="flex-row flex-wrap gap-x-5">
            <TextButton title={copy.change} className="px-0" onPress={onForm} disabled={leaving} />
            <TextButton title={copy.undo} className="px-0" onPress={onCantCome} disabled={leaving} />
          </View>
        </>
      ) : (
        <>
          <Text variant="meta" className="text-muted">
            {mine === null ? copy.noPage : copy.noPageMessage}
          </Text>
          {mine === null ? <Button title={copy.action} onPress={onForm} testID="event-coming" /> : message}
        </>
      )}
      {failed && mine ? (
        <Text variant="meta" className="text-muted" accessibilityLiveRegion="polite">
          {copy.failed}
        </Text>
      ) : null}
    </View>
  );
}

export interface RsvpActionProps {
  eventId: string;
  app: HostApp;
  host: string | null;
  onMessage: () => void;
}

/** The step on live data. Without an answer to show (signed out, or it did not load) the way to the host is still there. */
export function RsvpAction({ eventId, app, host, onMessage }: RsvpActionProps) {
  const { api, queryClient, prefs } = useDeps();
  const router = useRouter();
  const signedIn = useSessionState().status === "signed_in";
  const query = useQuery({ ...rsvpQuery(api, eventId), enabled: signedIn });
  const cantCome = useMutation(notComingMutation(api, queryClient, eventId));
  if (signedIn && query.isLoading) return null;
  return (
    <RsvpActionView
      app={app}
      host={host}
      mine={signedIn ? query.data?.rsvp : undefined}
      leaving={cantCome.isPending}
      failed={cantCome.isError}
      // navigate, not push: a second tap before the form is up would open it twice.
      onForm={() => {
        cantCome.reset();
        router.navigate(`/event/${encodeURIComponent(eventId)}/coming`);
      }}
      onMessage={onMessage}
      onCantCome={() => {
        moments.selection();
        cantCome.mutate(undefined, {
          onSuccess: () => telemetry(prefs).track("coming_set", { event_id: eventId, coming: false, shared: false }),
          onError: () => moments.error(),
        });
      }}
    />
  );
}
