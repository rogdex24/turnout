import { springs } from "@turnout/design-tokens";
import { type ReactNode, useEffect } from "react";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring } from "react-native-reanimated";

export interface RollProps {
  /** Every value it can show, in order. */
  values: readonly string[];
  /** Which of them shows. */
  at: number;
  /** The height of one value. */
  height: number;
  className?: string;
  children: (value: string) => ReactNode;
}

/** `roll`: a wheel of values behind a slot one value high. It turns to the one that shows, up for a later one, down for an earlier one. */
export function Roll({ values, at, height, className, children }: RollProps) {
  const still = useReducedMotion();
  const turned = useSharedValue(at);
  useEffect(() => {
    turned.set(still ? at : withSpring(at, springs.press));
  }, [at, still, turned]);
  const wheel = useAnimatedStyle(() => ({ transform: [{ translateY: -turned.get() * height }] }));
  return (
    <View className="overflow-hidden" style={{ height }}>
      <Animated.View style={wheel}>
        {values.map((value, place) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: a value can come twice, and the place is what it is
          <View key={place} className={className} style={{ height }}>
            {children(value)}
          </View>
        ))}
      </Animated.View>
    </View>
  );
}
