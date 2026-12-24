import { useEffect, useState } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { fade } from "./light";

export interface SheenProps {
  /** The color of the streak, from the tokens. */
  color: string;
  /** How bright it is in the middle. */
  strength?: number;
  /** How many times it passes; -1 keeps going while mounted. */
  times?: number;
  /** The first pass waits this long. */
  delay?: number;
  /** The corners it is clipped to. */
  className?: string;
}

/** A streak of light that crosses its parent, which clips it. It never takes a touch, and Reduce Motion leaves it out. */
export function Sheen({ color, strength = 0.55, times = 3, delay = 900, className = "rounded-pill" }: SheenProps) {
  const still = useReducedMotion();
  const [width, setWidth] = useState(0);
  const pass = useSharedValue(0);
  useEffect(() => {
    if (still || width === 0) return;
    pass.set(0);
    // The streak takes the first 40% and the rest is the pause between two passes.
    pass.set(withDelay(delay, withRepeat(withTiming(1, { duration: 2800, easing: Easing.linear }), times)));
  }, [pass, still, width, times, delay]);
  const streak = width * 0.45;
  const style = useAnimatedStyle(() => {
    const p = Easing.inOut(Easing.quad)(Math.min(1, pass.get() / 0.4));
    return { transform: [{ translateX: -streak * 1.4 + p * (width + streak * 2.8) }, { skewX: "-18deg" }] };
  });
  return (
    <View
      className={`absolute inset-0 overflow-hidden ${className}`}
      pointerEvents="none"
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
    >
      {still || width === 0 ? null : (
        <Animated.View
          className="absolute inset-y-0"
          style={[
            {
              width: streak,
              backgroundImage: `linear-gradient(90deg, ${fade(color, 0)}, ${fade(color, strength)} 45%, ${fade(color, strength)} 55%, ${fade(color, 0)})`,
            },
            style,
          ]}
        />
      )}
    </View>
  );
}
