import { springs } from "@turnout/design-tokens";
import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withRepeat,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { fade, LIGHT } from "./fx/light";
import { EDGE } from "./IconWell";
import { useColors } from "./theme";

const SIZE = 144;
const DISC = 76;
const RIPPLES = [0, 1, 2] as const;

/** An icon on a raised disc in a low light, for a page with nothing else to show. Rings leave it a few times and stop. `calm` only stands there. */
export function LitIcon({ icon: Glyph, calm = false }: { icon: PhosphorIcon; calm?: boolean }) {
  const colors = useColors();
  const still = useReducedMotion() || calm;
  const [hot, mid] = LIGHT;
  const up = useSharedValue(still ? 1 : 0);
  const wave = useSharedValue(0);
  useEffect(() => {
    if (still) return;
    up.set(withSpring(1, springs.reveal));
    wave.set(withDelay(250, withRepeat(withTiming(1, { duration: 2600, easing: Easing.linear }), 2)));
  }, [up, wave, still]);
  const rise = useAnimatedStyle(() => ({ transform: [{ scale: 0.5 + 0.5 * up.get() }] }));
  return (
    <View
      className="items-center justify-center"
      style={{ width: SIZE, height: SIZE }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <View
        className="absolute inset-0"
        style={{ backgroundImage: `radial-gradient(circle closest-side, ${fade(mid, 0.24)}, ${fade(mid, 0.09)} 55%, ${fade(mid, 0)})` }}
      />
      {still ? null : RIPPLES.map((n) => <Ripple key={n} wave={wave} offset={n / RIPPLES.length} color={hot} />)}
      <Animated.View
        className="items-center justify-center rounded-pill bg-surface-raised"
        style={[
          {
            width: DISC,
            height: DISC,
            boxShadow: EDGE,
          },
          rise,
        ]}
      >
        <Glyph size={34} color={colors.onPhoto} weight="duotone" duotoneColor={mid} duotoneOpacity={0.55} />
      </Animated.View>
    </View>
  );
}

function Ripple({ wave, offset, color }: { wave: SharedValue<number>; offset: number; color: string }) {
  const style = useAnimatedStyle(() => {
    const at = (wave.get() + offset) % 1;
    return { opacity: wave.get() > 0 && wave.get() < 1 ? (1 - at) * 0.3 : 0, transform: [{ scale: 1 + at * 0.95 }] };
  });
  return <Animated.View className="absolute rounded-pill border" style={[{ width: DISC, height: DISC, borderColor: color }, style]} />;
}
