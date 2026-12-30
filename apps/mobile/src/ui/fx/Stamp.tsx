import { colors } from "@turnout/design-tokens";
import { type ReactNode, useEffect, useState } from "react";
import { View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useReducedMotion, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { Burst } from "./Burst";
import { fade, LIGHT } from "./light";

const [hot, mid] = LIGHT;
const { onPhoto } = colors.dark;
/** What the sparks were drawn for. A larger stamp throws them as much further. */
const SIZE = 72;
/** How long the fall takes. What it reveals as it hits waits `delay` and this. */
export const FALL_MS = 260;

export interface StampProps {
  /** The tap just put it there: it comes down on the page. Otherwise it is simply there, as it is with Reduce Motion. */
  fresh: boolean;
  size?: number;
  /** How far it leans, in degrees. */
  tilt?: number;
  /** In the light. Off, it is ivory ink. */
  lit?: boolean;
  /** How long it waits before it falls. */
  delay?: number;
  /** It hit the page. The sparks fly then, and without this they fly as it starts to fall. Not called when nothing falls. */
  onLand?: () => void;
  testID?: string;
  /** What is drawn in the ring. */
  children: ReactNode;
}

/** A dashed ring of ink with something drawn in it, stamped on the page. Decoration: the words beside it say the same. */
export function Stamp({ fresh, size = SIZE, tilt = -14, lit = true, delay = 380, onLand, testID, children }: StampProps) {
  const still = useReducedMotion();
  const falls = fresh && !still;
  const [landed, setLanded] = useState(false);
  const down = useSharedValue(falls ? 0 : 1);
  const land = () => {
    setLanded(true);
    onLand?.();
  };
  // biome-ignore lint/correctness/useExhaustiveDependencies: it falls once, and calls the `onLand` it fell with
  useEffect(() => {
    if (!falls) return;
    down.set(
      withDelay(
        delay,
        withTiming(1, { duration: FALL_MS, easing: Easing.in(Easing.cubic) }, (finished) => {
          if (finished) scheduleOnRN(land);
        }),
      ),
    );
  }, [falls]);
  const style = useAnimatedStyle(() => ({
    opacity: Math.min(1, down.get() * 2.5),
    transform: [{ rotate: `${tilt}deg` }, { scale: 2.6 - 1.6 * down.get() }],
  }));
  const [ink, wash] = lit ? [hot, mid] : [fade(onPhoto, 0.62), onPhoto];
  return (
    <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" testID={testID}>
      <Burst on={onLand ? landed : true} fresh={fresh} scale={size / SIZE}>
        <Animated.View
          className="items-center justify-center rounded-pill border-2 border-dashed"
          style={[
            {
              width: size,
              height: size,
              borderColor: ink,
              backgroundImage: `radial-gradient(circle, ${fade(wash, lit ? 0.3 : 0.08)}, ${fade(wash, lit ? 0.06 : 0.02)} 70%)`,
            },
            style,
          ]}
        >
          {children}
        </Animated.View>
      </Burst>
    </View>
  );
}
