import { useMutation, useQuery } from "@tanstack/react-query";
import type { BookingState } from "@turnout/contract/app/activity";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedProps,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import Svg, { Path } from "react-native-svg";
import { bookingMutation, bookingQuery } from "@/api/booking";
import { booking as copy } from "@/copy/booking";
import { useDeps } from "@/providers/AppProviders";
import { useSessionState } from "@/providers/hooks";
import { Burst } from "@/ui/fx/Burst";
import { fade, LIGHT } from "@/ui/fx/light";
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
const STAMP = 72;
const TICK = 40;

/** The tick stamped on the ticket after a yes. It comes down on the paper as the light passes, and is simply there on a later visit. */
function Stamp({ fresh }: { fresh: boolean }) {
  const still = useReducedMotion();
  const [hot, mid] = LIGHT;
  const down = useSharedValue(fresh ? 0 : 1);
  const drawn = useSharedValue(fresh ? 0 : 1);
  useWash(fresh);
  useEffect(() => {
    if (!fresh) return;
    down.set(withDelay(380, withTiming(1, { duration: 260, easing: Easing.in(Easing.cubic) })));
    drawn.set(withDelay(600, withTiming(1, { duration: 320, easing: Easing.out(Easing.cubic) })));
  }, [fresh, down, drawn]);
  const land = useAnimatedStyle(() => ({
    opacity: Math.min(1, down.get() * 2.5),
    transform: [{ rotate: "-14deg" }, { scale: still ? 1 : 2.6 - 1.6 * down.get() }],
  }));
  const tick = useAnimatedProps(() => ({ strokeDashoffset: TICK * (1 - drawn.get()) }));
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID="booking-stamp">
      <Burst on fresh={fresh}>
        <Animated.View
          className="items-center justify-center rounded-pill border-2 border-dashed"
          style={[
            {
              width: STAMP,
              height: STAMP,
              borderColor: hot,
              backgroundImage: `radial-gradient(circle, ${fade(mid, 0.3)}, ${fade(mid, 0.06)} 70%)`,
            },
            land,
          ]}
        >
          <Svg width={40} height={40} viewBox="0 0 40 40">
            <AnimatedPath
              d="M8 21 L17 30 L33 11"
              stroke={hot}
              strokeWidth={5}
              strokeLinecap="round"
              strokeLinejoin="round"
              fill="none"
              strokeDasharray={TICK}
              animatedProps={tick}
            />
          </Svg>
        </Animated.View>
      </Burst>
    </View>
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
              <Stamp fresh={fresh} />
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
