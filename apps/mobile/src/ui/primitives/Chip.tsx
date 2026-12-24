import { colors, motion, sizes, springs } from "@turnout/design-tokens";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withSequence,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { cn } from "../cn";
import { LIGHT } from "../fx/light";
import { Press, type PressProps } from "./press";
import { Text } from "./Text";

export interface ChipProps extends Omit<PressProps, "children" | "effect"> {
  label: string;
  /** The chip is on: an ink pill with background-colored text. */
  selected?: boolean;
  className?: string;
}

const FILL = { duration: 340, easing: Easing.out(Easing.cubic) } as const;

/**
 * A pill chip, 44 dp tall, for filters and quick choices. Turning on, it fills with ivory from where the finger was, with the light
 * on the edge of the fill, and its label pops. The first draw is still.
 */
export function Chip({ label, selected = false, className, style, onPressIn, ...rest }: ChipProps) {
  const reduced = useReducedMotion();
  // Until it is measured it is taken to be wide, so a chip that starts on is full in its first frame.
  const [width, setWidth] = useState(160);
  const touch = useSharedValue<number | null>(null);
  const reach = useSharedValue(selected ? 1 : 0);
  const lit = useSharedValue(selected ? 1 : 0);
  const pop = useSharedValue(1);
  const was = useRef(selected);
  useEffect(() => {
    if (was.current === selected) return;
    was.current = selected;
    if (!selected) {
      lit.set(withTiming(0, { duration: motion.swapMs }));
      return;
    }
    lit.set(1);
    reach.set(0);
    reach.set(withTiming(1, FILL));
    if (!reduced) pop.set(withSequence(withTiming(motion.celebrateScale, { duration: 110 }), withSpring(1, springs.snappy)));
  }, [selected, reduced, lit, reach, pop]);
  const size = width * 2.1;
  const fill = useAnimatedStyle(() => ({
    opacity: lit.get(),
    transform: [{ translateX: (touch.get() ?? width / 2) - size / 2 }, { scale: reach.get() }],
  }));
  const word = useAnimatedStyle(() => ({ transform: [{ scale: pop.get() }] }));
  const [hot] = LIGHT;
  return (
    <Press
      effect="scaleSmall"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected }}
      className={cn("items-center justify-center rounded-pill border px-4", selected ? "border-ink" : "border-outline", className)}
      style={[{ minHeight: sizes.hitMin }, style]}
      onLayout={(event) => setWidth(event.nativeEvent.layout.width)}
      onPressIn={(event) => {
        touch.set(event.nativeEvent.locationX ?? null);
        onPressIn?.(event);
      }}
      {...rest}
    >
      <View className="absolute -inset-px overflow-hidden rounded-pill" testID={selected ? "chip-on" : undefined}>
        <Animated.View
          className="absolute rounded-pill bg-ink"
          style={[
            {
              width: size,
              height: size,
              top: (sizes.hitMin - size) / 2,
              backgroundImage: `radial-gradient(circle, ${colors.dark.onPhoto} 60%, ${hot} 92%)`,
            },
            fill,
          ]}
        />
      </View>
      <Animated.View style={word}>
        <Text variant="control" className={selected ? "text-center text-bg" : "text-center text-ink"}>
          {label}
        </Text>
      </Animated.View>
    </Press>
  );
}
