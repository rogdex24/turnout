import { colors } from "@turnout/design-tokens";
import { useEffect } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, { Easing, type SharedValue, useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { fade, LIGHT } from "@/ui/fx/light";
import { Stage, useScene } from "@/ui/fx/Stage";
import { PAGE_REST } from "@/ui/fx/useLoopClock";

/** How far down the page the light reaches, and the scroll at which nothing of it is left. */
const REACH = 460;
/** The middle of the light is this far above the header's first line, so its hottest part stays off the words. */
const SOURCE = 246;
export const LIGHT_GONE = 380;

const { bg } = colors.dark;

export interface TopLightProps {
  /** Where it stands along the top, 0 to 1. */
  x: number;
  /** Down, a still picture of it holds its place until the page's entrance. */
  up: boolean;
  /** Still while the page is covered or scrolled away from it. */
  on: boolean;
  scroll: SharedValue<number>;
}

/** The living light behind the top of Home. It goes up and out with the scroll, and grows as the page is pulled down. */
export function TopLight({ x, up, on, scroll }: TopLightProps) {
  const { top } = useSafeAreaInsets();
  // It comes up where it stands. From the stage's usual foot it would cross the whole page as a sheet of orange.
  const y = (top - SOURCE) / REACH;
  const style = useAnimatedStyle(() => {
    const down = scroll.get();
    return {
      opacity: Math.max(0, Math.min(1, 1 - down / LIGHT_GONE)),
      transform: [{ translateY: -Math.max(0, down) * 0.55 }, { scale: 1 + Math.max(0, -down) / 260 }],
    };
  });
  const wait = useSharedValue(1);
  useEffect(() => wait.set(withTiming(up ? 0 : 1, { duration: 1100, easing: Easing.in(Easing.quad) })), [up, wait]);
  const held = useAnimatedStyle(() => ({ opacity: wait.get() }));
  return (
    <Animated.View
      className="absolute inset-x-0 top-0"
      style={[{ height: REACH, transformOrigin: "top" }, style]}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="home-light"
    >
      <Stage on={on} rest={PAGE_REST} start={{ x, y }}>
        <Place x={x} y={y} up={up} />
        <Animated.View className="absolute inset-0" style={held}>
          <StillLight x={x} />
        </Animated.View>
        {/* It is brightest over the status bar and held darker from the wordmark down, where words stand on it. */}
        <View
          className="absolute inset-0"
          style={{ backgroundImage: `linear-gradient(180deg, ${fade(bg, 0)} ${Math.max(0, top - 24)}px, ${fade(bg, 0.2)} ${top + 10}px)` }}
        />
      </Stage>
    </Animated.View>
  );
}

/** One frame of the light as a gradient: what a page has at once, before the living one draws, and all a quiet page has. */
export function StillLight({ x }: Pick<TopLightProps, "x">) {
  const { top } = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const [, mid, deep] = LIGHT;
  return (
    <View
      className="absolute inset-x-0"
      style={{
        // The box starts at the middle of the light: Android drops a negative position and would put it in the middle of the page.
        top: top - SOURCE,
        height: REACH + SOURCE - top,
        backgroundImage: `radial-gradient(ellipse ${width * 1.65}px ${width * 1.77}px at ${x * 100}% 0px, ${fade(mid, 0.45)} 20%, ${deep} 38%, ${fade(deep, 0)} 62%)`,
      }}
      pointerEvents="none"
      testID="still-light"
    />
  );
}

function Place({ x, y, up }: Pick<TopLightProps, "x" | "up"> & { y: number }) {
  useScene({ level: up ? 0.5 : 0, x, y });
  return null;
}

/** Rows that scroll out go into the dark under the status bar instead of being cut there. */
export function TopEdge({ scroll }: { scroll: SharedValue<number> }) {
  const style = useAnimatedStyle(() => ({ opacity: Math.max(0, Math.min(1, scroll.get() / 60)) }));
  return (
    <Animated.View className="absolute inset-x-0 top-0" style={[{ height: 32 }, style]} pointerEvents="none">
      <View className="flex-1" style={{ backgroundImage: `linear-gradient(180deg, ${bg}, ${fade(bg, 0)})` }} />
    </Animated.View>
  );
}

/** Above the tab bar the page starts to go dark, and under it only a trace is left, so a bright poster never crosses its labels. */
const BAR_FADE = 48;

/** The dark behind the system's glass tab bar. It takes the height the bar has given the page's safe area. */
export function TabFade() {
  const { bottom } = useSafeAreaInsets();
  if (bottom === 0) return null;
  return (
    <View
      className="absolute inset-x-0 bottom-0"
      style={{
        height: bottom + BAR_FADE,
        backgroundImage: `linear-gradient(180deg, ${fade(bg, 0)}, ${fade(bg, 0.84)} ${BAR_FADE}px, ${fade(bg, 0.92)})`,
      }}
      pointerEvents="none"
    />
  );
}
