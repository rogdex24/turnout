import { colors, motion, sizes, springs } from "@turnout/design-tokens";
import { CaretRight, type Icon as PhosphorIcon } from "phosphor-react-native";
import { View } from "react-native";
import Animated, { useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming } from "react-native-reanimated";
import { cn } from "../cn";
import { fade } from "../fx/light";
import { IconWell } from "../IconWell";
import { Icon } from "./Icon";
import { Press, type PressProps } from "./press";
import { Text } from "./Text";

export interface RowProps extends Omit<PressProps, "children" | "effect"> {
  title: string;
  sub?: string;
  icon?: PhosphorIcon;
  /** Not lit, the row is gray, for a way out such as Delete account. */
  lit?: boolean;
  /** A caret at the end shows the row opens something. */
  caret?: boolean;
  className?: string;
}

/** A 56 dp row: icon, title, sub line and a caret. Pressed, a light runs in from the left, the icon grows and the caret steps forward. */
export function Row({ title, sub, icon, lit = true, caret = false, className, style, onPressIn, onPressOut, ...rest }: RowProps) {
  const still = useReducedMotion();
  const held = useSharedValue(0);
  const light = useAnimatedStyle(() => ({
    opacity: held.get(),
    transform: [{ translateX: still ? "0%" : `${(held.get() - 1) * 60}%` }],
  }));
  const grow = useAnimatedStyle(() => ({ transform: [{ scale: still ? 1 : 1 + 0.16 * held.get() }] }));
  const step = useAnimatedStyle(() => ({ transform: [{ translateX: still ? 0 : 6 * held.get() }] }));
  return (
    <Press
      effect="dim"
      accessibilityRole="button"
      accessibilityLabel={sub ? `${title}, ${sub}` : title}
      className={cn("flex-row items-center gap-3 overflow-hidden px-4 py-2", className)}
      style={[{ minHeight: sizes.row }, style]}
      onPressIn={(event) => {
        held.set(withTiming(1, { duration: motion.swapMs }));
        onPressIn?.(event);
      }}
      onPressOut={(event) => {
        held.set(withSpring(0, springs.gentle));
        onPressOut?.(event);
      }}
      {...rest}
    >
      {lit ? (
        <Animated.View
          className="absolute inset-0"
          pointerEvents="none"
          style={[{ backgroundImage: `linear-gradient(90deg, ${fade(colors.dark.ink, 0.1)}, ${fade(colors.dark.ink, 0)} 85%)` }, light]}
        />
      ) : null}
      {icon ? (
        <Animated.View style={grow}>
          <IconWell icon={icon} lit={lit} />
        </Animated.View>
      ) : null}
      <View className="flex-1">
        <Text variant="control" className="font-semibold">
          {title}
        </Text>
        {sub ? (
          <Text variant="meta" className="text-muted">
            {sub}
          </Text>
        ) : null}
      </View>
      {caret ? (
        <Animated.View style={step}>
          <Icon icon={CaretRight} size="sm" tone="muted" />
        </Animated.View>
      ) : null}
    </Press>
  );
}
