import { useMutation, useQuery } from "@tanstack/react-query";
import type { BookingState } from "@turnout/contract/app/activity";
import { View } from "react-native";
import { bookingMutation, bookingQuery } from "@/api/booking";
import { booking as copy } from "@/copy/booking";
import { useDeps } from "@/providers/AppProviders";
import { useSessionState } from "@/providers/hooks";
import { moments } from "@/ui/moments";
import { Button } from "@/ui/primitives/Button";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";

export interface BookingAnswerViewProps {
  state: BookingState;
  /** The last answer did not save. */
  failed?: boolean;
  onAnswer: (booked: boolean) => void;
}

/** "Did you book?" in the ticket stub, then the answer with a way to take it back. Nothing when there is nothing to ask. */
export function BookingAnswerView({ state, failed = false, onAnswer }: BookingAnswerViewProps) {
  if (state === "none") return null;
  return (
    <View className="gap-2.5" testID="booking-answer">
      {state === "ask" ? (
        <>
          <View className="gap-0.5">
            <Text variant="title" accessibilityLiveRegion="polite">
              {copy.question}
            </Text>
            <Text variant="meta" className="text-muted">
              {copy.why}
            </Text>
          </View>
          <View className="flex-row flex-wrap gap-2.5">
            <Button variant="secondary" className="grow" title={copy.yes} onPress={() => onAnswer(true)} />
            <Button variant="secondary" className="grow" title={copy.notYet} onPress={() => onAnswer(false)} />
          </View>
        </>
      ) : (
        <View>
          <Text variant="body" accessibilityLiveRegion="polite">
            {copy.booked}
          </Text>
          <TextButton title={copy.undo} className="self-start px-0" onPress={() => onAnswer(false)} />
        </View>
      )}
      {failed ? (
        <Text variant="meta" className="text-muted" accessibilityLiveRegion="polite">
          {copy.failed}
        </Text>
      ) : null}
    </View>
  );
}

/** The question on live data, for the event page. Asked only of a signed-in member: the answer is kept with their account. */
export function BookingAnswer({ eventId }: { eventId: string }) {
  const { api, queryClient } = useDeps();
  const signedIn = useSessionState().status === "signed_in";
  const query = useQuery({ ...bookingQuery(api, eventId), enabled: signedIn });
  const answer = useMutation(bookingMutation(api, queryClient, eventId));
  if (!signedIn || !query.data) return null;
  return (
    <BookingAnswerView
      state={query.data.state}
      failed={answer.isError}
      onAnswer={(booked) => {
        if (booked) moments.saved();
        else moments.selection();
        answer.mutate(booked, { onError: () => moments.error() });
      }}
    />
  );
}
