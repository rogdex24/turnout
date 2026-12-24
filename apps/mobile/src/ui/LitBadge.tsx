import type { Icon as PhosphorIcon } from "phosphor-react-native";
import { createContext, use, useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { Burst } from "./fx/Burst";
import { LIGHT } from "./fx/light";
import { EDGE } from "./IconWell";
import { Text } from "./primitives/Text";
import { displayFaceStyle } from "./textScale";
import { useColors } from "./theme";

const SIZE = 40;

/** 0 to 1 while the section around it arrives. A badge in it grows in its second half. */
export const ArrivalContext = createContext<SharedValue<number> | null>(null);

export type LitBadgeProps = { /** A tap just put it there: it comes up in a burst of sparks. */ fresh?: boolean } & (
  | { icon: PhosphorIcon; letter?: undefined }
  | { letter: string; icon?: undefined }
);

/** An icon or an initial on a small raised disc, beside a heading or a name. It grows into place as it arrives. Decoration: the words beside it say the same. */
export function LitBadge({ icon: Glyph, letter, fresh = false }: LitBadgeProps) {
  const colors = useColors();
  const still = useReducedMotion();
  const arrival = use(ArrivalContext);
  const own = useSharedValue(0);
  useEffect(() => {
    own.set(withDelay(fresh ? 60 : 220, withTiming(1, { duration: 520, easing: Easing.linear })));
  }, [own, fresh]);
  const [, mid] = LIGHT;
  const up = useAnimatedStyle(() => {
    if (still) return {};
    const at = arrival && !fresh ? Math.max(0, (arrival.get() - 0.4) / 0.6) : own.get();
    return { transform: [{ scale: 0.7 + 0.3 * (1 - (1 - at) ** 3) }] };
  });
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Burst on fresh={fresh}>
        <Animated.View
          className="items-center justify-center rounded-pill bg-surface-raised"
          style={[
            {
              width: SIZE,
              height: SIZE,
              boxShadow: EDGE,
            },
            up,
          ]}
        >
          {Glyph ? (
            <Glyph size={22} color={colors.onPhoto} weight="duotone" duotoneColor={mid} duotoneOpacity={0.55} />
          ) : (
            <Text
              variant="body"
              allowFontScaling={false}
              className="font-display font-extrabold uppercase text-on-photo"
              style={displayFaceStyle("display-numeral", 22)}
            >
              {letter}
            </Text>
          )}
        </Animated.View>
      </Burst>
    </View>
  );
}
