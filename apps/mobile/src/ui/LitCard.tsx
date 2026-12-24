import { motion } from "@turnout/design-tokens";
import { type ReactNode, useEffect } from "react";
import { View } from "react-native";
import Animated, { Easing, ReduceMotion, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { cn } from "./cn";
import { fade, LIGHT } from "./fx/light";

/**
 * A card with a hairline edge. While what it says is on, a low light comes up in the corner behind its badge and its top edge catches it.
 */
export function LitCard({ on, className, children }: { on: boolean; className?: string; children: ReactNode }) {
  const lit = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    lit.set(
      withTiming(on ? 1 : 0, { duration: on ? 700 : motion.swapMs, easing: Easing.out(Easing.cubic), reduceMotion: ReduceMotion.Never }),
    );
  }, [on, lit]);
  const style = useAnimatedStyle(() => ({ opacity: lit.get() }));
  const [hot, mid] = LIGHT;
  return (
    <View className={cn("rounded-card border border-line bg-surface", className)}>
      <Animated.View
        className="absolute -inset-px rounded-card"
        pointerEvents="none"
        style={[
          {
            backgroundImage: `radial-gradient(circle 170px at 0% 0%, ${fade(mid, 0.26)}, ${fade(mid, 0)})`,
            boxShadow: `inset 0 1px 0 ${fade(hot, 0.7)}, inset 0 0 0 1px ${fade(hot, 0.22)}`,
          },
          style,
        ]}
      />
      {children}
    </View>
  );
}
