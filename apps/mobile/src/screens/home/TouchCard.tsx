import { springs } from "@turnout/design-tokens";
import type { ReactNode } from "react";
import type { GestureResponderEvent } from "react-native";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { fade, LIGHT } from "@/ui/fx/light";
import type { Tilt } from "@/ui/fx/useTilt";
import { Press } from "@/ui/primitives/press";

const SPOT = 340;
const DEG = 180 / Math.PI;

const step = (deg: number) => {
  "worklet";
  return Math.round(deg * 20) / 20;
};

/** Where a finger is on a card, as shares of its size, and how far it is pressed, 0 to 1. */
export interface Touch {
  x: SharedValue<number>;
  y: SharedValue<number>;
  down: SharedValue<number>;
  width: SharedValue<number>;
  height: SharedValue<number>;
}

export interface TouchCardProps {
  label: string;
  testID: string;
  onPress: () => void;
  /** The finger came down. */
  onTouch?: () => void;
  className?: string;
  /** How the card leans by itself, for the ticket. */
  tilt?: Tilt;
  children: (touch: Touch) => ReactNode;
}

/** A card that gives like a real one: it sinks a little, leans toward the finger and comes back. `TouchLight` in it lights up under the finger. */
export function TouchCard({ label, testID, onPress, onTouch, className, tilt, children }: TouchCardProps) {
  const still = useReducedMotion();
  const touch: Touch = {
    x: useSharedValue(0.5),
    y: useSharedValue(0.5),
    down: useSharedValue(0),
    width: useSharedValue(1),
    height: useSharedValue(1),
  };
  const { x, y, down, width, height } = touch;
  const follow = ({ nativeEvent }: GestureResponderEvent) => {
    x.set(Math.max(0, Math.min(1, (nativeEvent.locationX ?? 0) / width.get())));
    y.set(Math.max(0, Math.min(1, (nativeEvent.locationY ?? 0) / height.get())));
  };
  // In steps too small to see, so the sensor's noise in a still hand does not redraw the card on every frame.
  const nod = useDerivedValue(() => (tilt ? step(tilt.y.get() * DEG * 0.14) : 0));
  const turn = useDerivedValue(() => (tilt ? step(tilt.x.get() * DEG * 0.18) : 0));
  const lean = useAnimatedStyle(() => {
    if (still) return {};
    const at = down.get();
    return {
      transform: [
        { perspective: 700 },
        { rotateX: `${(0.5 - y.get()) * 5 * at + nod.get()}deg` },
        { rotateY: `${(x.get() - 0.5) * 6 * at + turn.get()}deg` },
        { scale: 1 - 0.03 * at },
      ],
    };
  });
  return (
    <Press
      effect="dim"
      accessibilityRole="button"
      accessibilityLabel={label}
      testID={testID}
      className={className}
      onLayout={({ nativeEvent }) => {
        width.set(nativeEvent.layout.width);
        height.set(nativeEvent.layout.height);
      }}
      onPress={onPress}
      onPressIn={(event) => {
        onTouch?.();
        follow(event);
        down.set(withTiming(1, { duration: 110 }));
      }}
      onPressMove={follow}
      onPressOut={() => down.set(withSpring(0, springs.snappy))}
    >
      <Animated.View style={lean} pointerEvents="none">
        {tilt?.sense}
        {children(touch)}
      </Animated.View>
    </Press>
  );
}

/** The light under the finger. It fills the box it is put in, which clips it. */
export function TouchLight({ touch }: { touch: Touch }) {
  const [hot, mid] = LIGHT;
  const { x, y, down, width, height } = touch;
  const style = useAnimatedStyle(() => ({
    opacity: down.get(),
    transform: [
      { translateX: x.get() * width.get() - SPOT / 2 },
      { translateY: y.get() * height.get() - SPOT / 2 },
      { scale: 0.45 + 0.55 * down.get() },
    ],
  }));
  return (
    <Animated.View
      className="absolute left-0 top-0"
      pointerEvents="none"
      style={[
        {
          width: SPOT,
          height: SPOT,
          backgroundImage: `radial-gradient(circle closest-side, ${fade(hot, 0.34)}, ${fade(mid, 0.2)} 42%, ${fade(mid, 0)})`,
        },
        style,
      ]}
    />
  );
}
