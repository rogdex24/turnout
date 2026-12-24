// Board: B2.2
import { Redirect, router, usePreventRemove } from "expo-router";
import { useState } from "react";
import { View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import { CodeScreen } from "@/screens/signin/CodeScreen";
import { useSignInFlow } from "@/screens/signin/SignInFlow";
import { useLeave } from "@/ui/fx/useStepFade";

/** Where a swipe back starts, from the left edge, and how far it has to go. */
const EDGE = 24;
const FAR = 50;

export default function Code() {
  const { challenge, forget } = useSignInFlow();
  const leave = useLeave();
  const [left, setLeft] = useState(false);
  // Every way back (the button, Change number, the swipe, Android's back) waits for the words to go out first.
  usePreventRemove(challenge !== null && !left, ({ repeat }) =>
    leave(() => {
      setLeft(true);
      repeat();
    }),
  );
  // A cold start on this route has no code to enter, so go to the phone step.
  if (!challenge) return <Redirect href="/sign-in" />;
  const swipe = Gesture.Pan()
    .runOnJS(true)
    .hitSlop({ left: 0, width: EDGE })
    .activeOffsetX(12)
    .failOffsetY([-20, 20])
    .onEnd((event) => {
      if (event.translationX > FAR) router.back();
    });
  return (
    <GestureDetector gesture={swipe}>
      <View className="flex-1" collapsable={false}>
        <CodeScreen
          onChangeNumber={() => {
            forget();
            router.back();
          }}
        />
      </View>
    </GestureDetector>
  );
}
