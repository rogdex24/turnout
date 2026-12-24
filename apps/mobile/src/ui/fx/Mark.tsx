import { colors } from "@turnout/design-tokens";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
} from "react-native-reanimated";
import { MARK } from "../markShape";

/** The native splash draws the mark at this size (app.config.ts, `imageWidth`), so the app's first frame lands on it exactly. */
export const SPLASH_MARK = 200;
const SPRING = { damping: 13, stiffness: 150, mass: 1 };
const { body, head, heads } = MARK;

export interface MarkProps {
  size: number;
  color?: string;
  /** Play the two arriving at the sides of the one who waits. Without it the mark is just whole. */
  arrive?: boolean;
  /** Hold the arrival until the screen is drawing smoothly. */
  ready?: boolean;
  delay?: number;
}

/**
 * The mark. When it arrives, one person stands there, one comes from each side, and the three bump together into the T. Plain views, not
 * a canvas: it has to be on screen in the same frame the splash leaves.
 */
export function Mark({ size, color = colors.dark.onPhoto, arrive = false, ready = true, delay = 60 }: MarkProps) {
  const still = useReducedMotion();
  const play = arrive && !still;
  const left = useSharedValue(play ? 0 : 1);
  const right = useSharedValue(play ? 0 : 1);
  useEffect(() => {
    if (!play || !ready) return;
    left.set(withDelay(delay, withSpring(1, SPRING)));
    right.set(withDelay(delay + 130, withSpring(1, SPRING)));
  }, [play, ready, delay, left, right]);
  const k = size / MARK.size;
  // The middle one is nudged by whoever just came in.
  const middle = useAnimatedStyle(() => ({ transform: [{ translateX: (left.get() - right.get()) * 26 * k }] }));
  return (
    <View style={{ width: size, height: size }} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Animated.View style={[disc(heads[1], k, color), middle]} />
      <View
        style={{
          position: "absolute",
          left: body.x * k,
          top: (body.y - 8) * k,
          width: body.width * k,
          height: body.height * k,
          borderRadius: body.r * k,
          backgroundColor: color,
        }}
      />
      <Arriving at={left} x={heads[0]} from={-460} k={k} color={color} />
      <Arriving at={right} x={heads[2]} from={460} k={k} color={color} />
    </View>
  );
}

const disc = (x: number, k: number, color: string) =>
  ({
    position: "absolute",
    left: (x - head.r) * k,
    top: (head.y - head.r - 8) * k,
    width: head.r * 2 * k,
    height: head.r * 2 * k,
    borderRadius: head.r * k,
    backgroundColor: color,
  }) as const;

function Arriving({ at, x, from, k, color }: { at: SharedValue<number>; x: number; from: number; k: number; color: string }) {
  const style = useAnimatedStyle(() => ({
    opacity: Math.max(0, Math.min(1, at.get() * 2)),
    transform: [{ translateX: (1 - at.get()) * from * k }],
  }));
  return <Animated.View style={[disc(x, k, color), style]} />;
}
