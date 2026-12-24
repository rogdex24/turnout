import { motion } from "@turnout/design-tokens";
import { type ReactNode, useEffect } from "react";
import { View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { Burst } from "./fx/Burst";
import { fade, LIGHT } from "./fx/light";

export interface LitToggleProps {
  on: boolean;
  className?: string;
  /** The button, with a clear ground. */
  children: ReactNode;
}

/** The ground behind a pill that is a toggle, such as Save or Follow: it opens from the middle as it turns on, with sparks, and stays raised with a lit edge. */
export function LitToggle({ on, className, children }: LitToggleProps) {
  const still = useReducedMotion();
  const lit = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    lit.set(
      withTiming(on ? 1 : 0, { duration: on ? 420 : motion.swapMs, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }),
    );
  }, [on, lit]);
  const glow = useAnimatedStyle(() => ({ opacity: Math.min(1, lit.get() * 1.6) }));
  const open = useAnimatedStyle(() => ({ transform: [{ scaleX: still ? 1 : 0.12 + 0.88 * lit.get() }] }));
  const [hot] = LIGHT;
  return (
    <View className={className}>
      <Animated.View className="absolute inset-0 rounded-pill" pointerEvents="none" style={glow}>
        <View className="flex-1 overflow-hidden rounded-pill">
          <Animated.View
            className="flex-1 rounded-pill bg-surface-raised"
            style={[{ boxShadow: `inset 0 0 0 1px ${fade(hot, 0.6)}` }, open]}
          />
        </View>
      </Animated.View>
      <Burst on={on}>{children}</Burst>
    </View>
  );
}
