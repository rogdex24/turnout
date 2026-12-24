import { colors } from "@turnout/design-tokens";
import { CaretDoubleRight } from "phosphor-react-native";
import { useState } from "react";
import { View } from "react-native";
import { Gesture, GestureDetector } from "react-native-gesture-handler";
import Animated, {
  type SharedValue,
  useAnimatedReaction,
  useAnimatedStyle,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { moments } from "../moments";
import { Icon } from "../primitives/Icon";
import { Text } from "../primitives/Text";
import { fade, LIGHT } from "./light";
import { Sheen } from "./Sheen";

const KNOB = 56;
const PAD = 5;
const [hot, mid, deep] = LIGHT;

export interface SlideToEnterProps {
  title: string;
  /** 0 to 1 as the knob goes across. The screen can tie its light to it. */
  progress: SharedValue<number>;
  onEnter: () => void;
  testID?: string;
}

/**
 * Slide the knob across to come in: the track fills with light behind it. A tap does the same by itself, so nobody has to drag, and a
 * screen reader meets a plain button.
 */
export function SlideToEnter({ title, progress, onEnter, testID }: SlideToEnterProps) {
  const [width, setWidth] = useState(0);
  const entered = useSharedValue(false);
  const travel = Math.max(1, width - KNOB - PAD * 2);

  const enter = () => {
    if (entered.get()) return;
    entered.set(true);
    moments.entered();
    onEnter();
  };
  const run = () => {
    progress.set(
      withTiming(1, { duration: 420 }, (finished) => {
        if (finished) scheduleOnRN(enter);
      }),
    );
  };
  // A small tick at each quarter, like a wheel turning.
  useAnimatedReaction(
    () => Math.floor(progress.get() * 4),
    (now, before) => {
      if (before !== null && now > before && now < 4) scheduleOnRN(moments.selection);
    },
  );
  const drag = Gesture.Pan()
    .activeOffsetX([-6, 6])
    .onUpdate((event) => {
      progress.set(Math.max(0, Math.min(1, event.translationX / travel)));
    })
    .onEnd((event) => {
      if (progress.get() > 0.72 || event.velocityX > 900) {
        progress.set(withSpring(1, { damping: 30, stiffness: 260, mass: 1, overshootClamping: true }));
        scheduleOnRN(enter);
      } else progress.set(withSpring(0, { damping: 16, stiffness: 180, mass: 1 }));
    });
  const tap = Gesture.Tap().onEnd(() => scheduleOnRN(run));

  const knob = useAnimatedStyle(() => ({ transform: [{ translateX: progress.get() * travel }] }));
  const fill = useAnimatedStyle(() => ({ width: KNOB + PAD * 2 + progress.get() * travel, opacity: 0.35 + 0.65 * progress.get() }));
  const label = useAnimatedStyle(() => ({
    opacity: 1 - Math.min(1, progress.get() * 2.2),
    transform: [{ translateX: progress.get() * 40 }],
  }));
  return (
    <GestureDetector gesture={Gesture.Exclusive(drag, tap)}>
      <View
        accessible
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityActions={[{ name: "activate" }]}
        onAccessibilityAction={run}
        onAccessibilityTap={run}
        onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
        className="justify-center overflow-hidden rounded-pill border"
        style={{ height: KNOB + PAD * 2, backgroundColor: fade(colors.dark.onPhoto, 0.08), borderColor: fade(colors.dark.onPhoto, 0.22) }}
        testID={testID}
      >
        <Animated.View
          className="absolute inset-y-0 left-0 rounded-pill"
          style={[{ backgroundImage: `linear-gradient(90deg, ${deep}, ${mid} 45%, ${hot})` }, fill]}
        />
        <Animated.View className="items-center" style={[{ paddingLeft: KNOB, paddingRight: PAD * 3 }, label]}>
          <Text variant="title" numberOfLines={1}>
            {title}
          </Text>
        </Animated.View>
        <Sheen color={colors.dark.onPhoto} strength={0.22} times={-1} delay={600} />
        <Animated.View
          className="absolute items-center justify-center rounded-pill bg-on-photo"
          style={[{ width: KNOB, height: KNOB, left: PAD, boxShadow: `0 0 24px ${fade(hot, 0.55)}` }, knob]}
        >
          <Icon icon={CaretDoubleRight} tone="onPrimary" weight="bold" />
        </Animated.View>
      </View>
    </GestureDetector>
  );
}
