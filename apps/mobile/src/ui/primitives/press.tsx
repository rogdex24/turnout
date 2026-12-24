import { pressed, springs } from "@turnout/design-tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { Animated, type GestureResponderEvent, Pressable, type PressableProps, type StyleProp, type ViewStyle } from "react-native";

const AnimatedPressable = Animated.createAnimatedComponent(Pressable);

export interface PressProps extends Omit<PressableProps, "style"> {
  /** `scale` for buttons, `scaleSmall` for chips and icon buttons, where 3% cannot be seen, `dim` for rows, cards and links, `sink` for the primary button. */
  effect: "scale" | "scaleSmall" | "dim" | "sink";
  /** `sink` only: drawn on the moving face, under the label. */
  face?: ReactNode;
  children?: ReactNode;
  /** Never a function of the press state: the feedback is the animation. */
  style?: StyleProp<ViewStyle>;
}

/**
 * The `press` motion (DESIGN.md, Mobile app, Motion) under every control: down in `inMs`, a small control back up on the `press` spring
 * and a dimmed one over `outMs`. A dimmed control sits in a scrolling list and opens something, so it waits `listDelayMs`, which keeps
 * a scroll that starts on it from blinking, and it takes one press per `againMs`, so a double tap
 * opens one page. A checkbox opens nothing and takes every press.
 */
export function Press({ effect, style, disabled, face, children, onPress, onPressIn, onPressOut, ...rest }: PressProps) {
  const [value] = useState(() => new Animated.Value(1));
  const held = useRef(false);
  const opened = useRef(0);
  const dim = effect === "dim";
  const sink = effect === "sink";
  const opens = dim && rest.accessibilityRole !== "checkbox";

  const down = { transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [pressed.lip, 0] }) }] };

  const letGo = () => {
    if (!held.current) return;
    held.current = false;
    (dim
      ? Animated.timing(value, { toValue: 1, duration: pressed.outMs, useNativeDriver: true })
      : Animated.spring(value, { toValue: 1, ...springs.press, useNativeDriver: true })
    ).start();
  };
  // A control its own press turns off, such as Send, is not told the finger left.
  useEffect(() => {
    if (disabled) letGo();
  });

  return (
    <AnimatedPressable
      {...rest}
      disabled={disabled}
      unstable_pressDelay={dim ? pressed.listDelayMs : undefined}
      onPress={
        opens && onPress
          ? (event: GestureResponderEvent) => {
              const now = performance.now();
              if (opened.current !== 0 && now - opened.current < pressed.againMs) return;
              opened.current = now;
              onPress(event);
            }
          : onPress
      }
      onPressIn={(event: GestureResponderEvent) => {
        held.current = true;
        Animated.timing(value, {
          toValue: dim ? pressed.opacity : sink ? 0 : pressed[effect],
          duration: pressed.inMs,
          useNativeDriver: true,
        }).start();
        onPressIn?.(event);
      }}
      onPressOut={(event: GestureResponderEvent) => {
        letGo();
        onPressOut?.(event);
      }}
      style={[style, dim ? { opacity: value } : sink ? null : { transform: [{ scale: value }] }]}
    >
      {sink ? (
        <>
          <Animated.View
            className="absolute inset-x-0 top-0 overflow-hidden rounded-pill border-t border-gleam bg-primary"
            style={[{ bottom: pressed.lip }, down]}
          >
            {face}
          </Animated.View>
          <Animated.View className="items-center justify-center self-stretch" style={[{ marginBottom: pressed.lip }, down]}>
            {children}
          </Animated.View>
        </>
      ) : (
        children
      )}
    </AnimatedPressable>
  );
}
