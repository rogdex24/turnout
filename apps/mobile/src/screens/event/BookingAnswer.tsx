import { useMutation, useQuery } from "@tanstack/react-query";
import type { BookingState } from "@turnout/contract/app/activity";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, { Easing, useAnimatedProps, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { bookingMutation, bookingQuery } from "@/api/booking";
import { booking as copy } from "@/copy/booking";
import { useDeps } from "@/providers/AppProviders";
import { useSessionState } from "@/providers/hooks";
import { LIGHT } from "@/ui/fx/light";
import { Stamp } from "@/ui/fx/Stamp";
import { useTurned } from "@/ui/fx/useTurned";
import { moments } from "@/ui/moments";
import { FadeIn, Swap } from "@/ui/motion";
import { Button } from "@/ui/primitives/Button";
import { Text } from "@/ui/primitives/Text";
import { TextButton } from "@/ui/primitives/TextButton";
import { useWash } from "./page";

export interface BookingAnswerViewProps {
  state: BookingState;
  /** The last answer did not save. */
  failed?: boolean;
  onAnswer: (booked: boolean) => void;
}

const AnimatedPath = Animated.createAnimatedComponent(Path);
const TICK = 40;

/** The tick stamped on the ticket after a yes. It comes down on the paper as the light passes, and is simply there on a later visit. */
function TickStamp({ fresh }: { fresh: boolean }) {
  const drawn = useSharedValue(fresh ? 0 : 1);
  useWash(fresh);
  useEffect(() => {
    if (fresh) drawn.set(withDelay(600, withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) })));
  }, [fresh, drawn]);
  const tick = useAnimatedProps(() => ({ strokeDashoffset: TICK * (1 - drawn.get()) }));
  return (
    <Stamp fresh={fresh} testID="booking-stamp">
      <Svg width={40} height={40} viewBox="0 0 40 40">
        <AnimatedPath
          d="M8 21 L17 30 L33 11"
          stroke={LIGHT[0]}
          strokeWidth={5}
          strokeLinecap="round"
          strokeLinejoin="round"
          fill="none"
          strokeDasharray={TICK}
          animatedProps={tick}
        />
      </Svg>
    </Stamp>
  );
}

/** "Did you book?" in the ticket stub, then the answer with a way to take it back. Nothing when there is nothing to ask. */
export function BookingAnswerView({ state, failed = false, onAnswer }: BookingAnswerViewProps) {
  const fresh = useTurned(state, "ask") && state === "booked";
  return (
    <Swap on={state} className="gap-2.5" testID="booking-answer">
      {state === "none" ? null : (
        <>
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
            <View className="flex-row items-center gap-3">
              <View className="flex-1">
                <Text variant="body" accessibilityLiveRegion="polite">
                  {copy.booked}
                </Text>
                <TextButton title={copy.undo} className="self-start px-0" onPress={() => onAnswer(false)} />
              </View>
              <TickStamp fresh={fresh} />
            </View>
          )}
          {failed ? (
            <FadeIn>
              <Text variant="meta" className="text-muted" accessibilityLiveRegion="polite">
                {copy.failed}
              </Text>
            </FadeIn>
          ) : null}
        </>
      )}
    </Swap>
  );
}

/** The question on live data, for the event page. Asked only of a signed-in member: the answer is kept with their account. */
export function BookingAnswer({ eventId }: { eventId: string }) {
  const { api, queryClient } = useDeps();
  const signedIn = useSessionState().status === "signed_in";
  const query = useQuery({ ...bookingQuery(api, eventId), enabled: signedIn });
  const answer = useMutation(bookingMutation(api, queryClient, eventId));
  return (
    <BookingAnswerView
      // Drawn while there is nothing to ask, so a question that comes later fades in.
      state={signedIn && query.data ? query.data.state : "none"}
      failed={answer.isError}
      onAnswer={(booked) => {
        if (booked) moments.saved();
        else moments.selection();
        answer.mutate(booked, { onError: () => moments.error() });
      }}
    />
  );
}
