import { springs } from "@turnout/design-tokens";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { Burst } from "@/ui/fx/Burst";
import { fade, LIGHT } from "@/ui/fx/light";
import { EDGE } from "@/ui/IconWell";
import { Text } from "@/ui/primitives/Text";
import { displayFaceStyle } from "@/ui/textScale";

const SIZE = 92;
const RINGS = [0, 0.33, 0.66] as const;

/** The host's initial on a raised disc, with a low light under it. Rings of light leave it on every follow. */
export function HostSign({ name, following, live }: { name: string; following: boolean; live: boolean }) {
  const still = useReducedMotion();
  const up = useSharedValue(still ? 1 : 0);
  const wave = useSharedValue(0);
  useEffect(() => {
    if (!still && live) up.set(withDelay(120, withSpring(1, springs.reveal)));
  }, [up, still, live]);
  // `following` plays the rings again.
  useEffect(() => {
    if (still || !live) return;
    wave.set(0);
    wave.set(withDelay(200, withTiming(1, { duration: 1900, easing: Easing.out(Easing.quad) })));
  }, [wave, still, live, following]);
  const rise = useAnimatedStyle(() => ({ transform: [{ scale: 0.8 + 0.2 * up.get() }] }));
  const [hot, mid] = LIGHT;
  return (
    <View
      className="items-center justify-center"
      style={{ width: SIZE, height: SIZE }}
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      {RINGS.map((delay) => (
        <Ring key={delay} wave={wave} delay={delay} color={hot} />
      ))}
      <Burst on={following}>
        <Animated.View
          className="items-center justify-center rounded-pill bg-surface-raised"
          style={[
            {
              width: SIZE,
              height: SIZE,
              backgroundImage: `radial-gradient(circle at 50% 118%, ${fade(mid, 0.55)}, ${fade(mid, 0)} 62%)`,
              boxShadow: EDGE,
            },
            rise,
          ]}
        >
          <Text
            variant="body"
            allowFontScaling={false}
            className="font-display font-black uppercase text-on-photo"
            style={displayFaceStyle("display-poster", 54)}
          >
            {/* A character, not a code unit: a name can start with an emoji. */}
            {[...name.trim()][0] ?? ""}
          </Text>
        </Animated.View>
      </Burst>
    </View>
  );
}

function Ring({ wave, delay, color }: { wave: SharedValue<number>; delay: number; color: string }) {
  const style = useAnimatedStyle(() => {
    const at = Math.max(0, Math.min(1, (wave.get() - delay * 0.5) / (1 - delay * 0.5)));
    return { opacity: at > 0 ? (1 - at) * 0.8 : 0, transform: [{ scale: 1 + at * 1.5 }] };
  });
  return <Animated.View className="absolute rounded-pill border-2" style={[{ width: SIZE, height: SIZE, borderColor: color }, style]} />;
}
