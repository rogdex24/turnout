import { Canvas, Circle, Group, Rect, Skia } from "@shopify/react-native-skia";
import { colors } from "@turnout/design-tokens";
import { useEffect, useState } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  useAnimatedStyle,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { LIGHT } from "@/ui/fx/light";
import { Mark, SPLASH_MARK } from "@/ui/fx/Mark";
import { useSettled } from "@/ui/fx/useSettled";
import { MARK } from "@/ui/markShape";

const c = colors.dark;
const [hot, mid] = LIGHT;
const GATHER_MS = 620;
const OPEN_MS = 620;

let waits = 0;
/** How long the screen under an opening waits before its own entrance: until the hole is open enough to see it. 0 when none plays. */
export function openingMs(): number {
  return waits;
}

/** Home's entrance waits this long while the caller is over it. */
export function useHomeWaits(ms: number): void {
  useEffect(() => {
    waits = ms;
    return () => {
      waits = 0;
    };
  }, [ms]);
}

/**
 * The way into the app for someone who is signed in. It starts on the splash's own frame, the two others turn up, and the middle one's
 * head opens like a door onto Home, with a ring of light around the edge. It takes no touches, so Home already works under it.
 */
export function Opening() {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const [gone, setGone] = useState(false);
  const settled = useSettled(!still);
  const p = useSharedValue(0);
  useHomeWaits(still || gone ? 0 : GATHER_MS + OPEN_MS * 0.55);
  useEffect(() => {
    if (!settled) return;
    p.set(
      withDelay(
        still ? 0 : GATHER_MS,
        withTiming(1, { duration: still ? 250 : OPEN_MS, easing: Easing.bezier(0.7, 0, 0.2, 1) }, (finished) => {
          if (finished) scheduleOnRN(setGone, true);
        }),
      ),
    );
  }, [p, still, settled]);
  const cx = width / 2;
  const cy = height / 2 + ((MARK.head.y - 520) * SPLASH_MARK) / MARK.size;
  const reach = Math.hypot(width, height) * 0.62;
  const r = useDerivedValue(() => (still ? 0 : p.get() * reach));
  const hole = useDerivedValue(() => Skia.PathBuilder.Make().addCircle(cx, cy, Math.max(0.01, r.get())).build());
  const ring = useDerivedValue(() => 26 * Math.sin(Math.min(1, p.get()) * Math.PI));
  const outer = useDerivedValue(() => r.get() + ring.get());
  const all = useAnimatedStyle(() => ({ opacity: still ? 1 - p.get() : 1 }));
  const mark = useAnimatedStyle(() => ({ opacity: 1 - Math.min(1, p.get() * 5) }));
  if (gone) return null;
  return (
    <Animated.View
      className="absolute inset-0"
      style={all}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="opening"
    >
      <Canvas style={{ position: "absolute", width, height }}>
        <Group clip={hole} invertClip>
          <Rect x={0} y={0} width={width} height={height} color={c.stage} />
        </Group>
        <Circle cx={cx} cy={cy} r={r} style="stroke" strokeWidth={ring} color={hot} />
        <Circle cx={cx} cy={cy} r={outer} style="stroke" strokeWidth={ring} color={mid} />
      </Canvas>
      <View className="flex-1 items-center justify-center">
        <Animated.View style={mark}>
          <Mark size={SPLASH_MARK} arrive ready={settled} />
        </Animated.View>
      </View>
    </Animated.View>
  );
}
