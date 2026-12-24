import { colors } from "@turnout/design-tokens";
import { useEffect } from "react";
import { useWindowDimensions, View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withTiming,
} from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { fade, LIGHT } from "./light";

export const RIPPLE_MS = 900;
/** Across a page in the same light it needs longer to be seen. */
const WASH_MS = 1300;

export interface RippleProps {
  /** Where it starts, as a share of the screen. The middle by default. */
  x?: number;
  y?: number;
  /**
   * `cover` ends on the stage color over everything, for a change of scene; `clear` washes through and is gone; `wash` does so over a page lit in the
   * same tone: white leads it, and it leaves out the dark end, which would dim the words it passes.
   */
  end?: "cover" | "clear" | "wash";
  onDone?: () => void;
}

/** Rings of light that open from one point over the whole screen: something just went right. Mount it to play it. */
export function Ripple({ x = 0.5, y = 0.5, end = "clear", onDone }: RippleProps) {
  const { width, height } = useWindowDimensions();
  const still = useReducedMotion();
  const p = useSharedValue(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: played once, on mount; a new onDone each render must not play it again
  useEffect(() => {
    p.set(
      withTiming(1, { duration: still ? 250 : end === "wash" ? WASH_MS : RIPPLE_MS, easing: Easing.linear }, (finished) => {
        if (finished && onDone) scheduleOnRN(onDone);
      }),
    );
  }, [p, still]);
  const [hot, mid, deep] = LIGHT;
  const last = end === "cover" ? colors.dark.stage : null;
  const rings = last ? [deep, mid, hot, last] : end === "wash" ? [colors.dark.onPhoto, hot, mid] : [deep, mid, hot];
  return (
    <View
      className="absolute inset-0 overflow-hidden"
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      testID="ripple"
    >
      {rings.map((color, i) => (
        <Ring
          key={color}
          p={p}
          color={color}
          index={i}
          count={rings.length}
          still={still}
          clear={last === null}
          // Behind the white ring the page's words are read again at once.
          soft={end === "wash" && i > 0}
          at={[x * width, y * height]}
          reach={Math.hypot(width, height)}
        />
      ))}
    </View>
  );
}

function Ring({
  p,
  color,
  index,
  count,
  still,
  clear,
  soft,
  at,
  reach,
}: {
  p: SharedValue<number>;
  color: string;
  index: number;
  count: number;
  still: boolean;
  clear: boolean;
  soft: boolean;
  at: [number, number];
  reach: number;
}) {
  const style = useAnimatedStyle(() => {
    const starts = (index / count) * 0.42;
    const open = Math.max(0, Math.min(1, (p.get() - starts) / 0.55));
    if (still) {
      const seen = clear ? Math.sin(p.get() * Math.PI) * 0.5 : p.get();
      return { opacity: index === count - 1 ? seen : 0, transform: [{ scale: 1 }] };
    }
    return { opacity: open === 0 ? 0 : soft ? 0.5 : 1, transform: [{ scale: Easing.out(Easing.quad)(open) * (clear ? 1.5 : 1) }] };
  });
  return (
    <Animated.View
      className="absolute rounded-pill"
      style={[
        { width: reach * 2, height: reach * 2, left: at[0] - reach, top: at[1] - reach, borderRadius: reach },
        // A ring that clears is hollow: it sweeps the page and the page is there again behind it.
        clear && !still
          ? {
              backgroundImage: `radial-gradient(closest-side, ${fade(color, 0)} 42%, ${color} 74%, ${fade(color, 0.7)} 82%, ${fade(color, 0)})`,
            }
          : { backgroundColor: color },
        style,
      ]}
    />
  );
}
