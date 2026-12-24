import { colors } from "@turnout/design-tokens";
import { useEffect } from "react";
import { View } from "react-native";
import Animated, {
  Easing,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withRepeat,
  withTiming,
} from "react-native-reanimated";
import { common } from "@/copy/common";
import { cn } from "./cn";
import { fade } from "./fx/light";
import { Waiting } from "./motion";

const { ink } = colors.dark;

export interface SkeletonRowProps {
  /** A poster-sized block above the lines, for a card. */
  card?: boolean;
  /** Two poster tiles side by side instead of lines. */
  tiles?: boolean;
}

/** A loading placeholder in the skeleton color, with a light passing over it. It shows only when the wait is long enough to notice. */
export function SkeletonRow({ card = false, tiles = false }: SkeletonRowProps) {
  const still = useReducedMotion();
  const pass = useSharedValue(0);
  useEffect(() => {
    if (!still) pass.set(withRepeat(withTiming(1, { duration: 1500, easing: Easing.inOut(Easing.quad) }), -1));
  }, [pass, still]);
  const light = { pass };
  return (
    <View accessible accessibilityLabel={common.loading} accessibilityState={{ busy: true }}>
      <Waiting className="gap-3 px-4 py-3">
        {card ? <Bone {...light} className="h-44 rounded-featured" /> : null}
        {tiles ? (
          <View className="flex-row gap-3">
            <Bone {...light} className="h-48 flex-1 rounded-card" />
            <Bone {...light} className="h-48 flex-1 rounded-card" />
          </View>
        ) : null}
        <Bone {...light} className="h-4 w-3/4 rounded-pill" />
        <Bone {...light} className="h-3 w-1/2 rounded-pill" />
      </Waiting>
    </View>
  );
}

function Bone({ pass, className }: { pass: SharedValue<number>; className: string }) {
  const style = useAnimatedStyle(() => ({ transform: [{ translateX: `${-110 + pass.get() * 220}%` }] }));
  return (
    <View className={cn("overflow-hidden bg-skeleton", className)}>
      <Animated.View
        className="absolute inset-0"
        style={[
          {
            backgroundImage: `linear-gradient(105deg, ${fade(ink, 0)} 20%, ${fade(ink, 0.09)} 50%, ${fade(ink, 0)} 80%)`,
          },
          style,
        ]}
      />
    </View>
  );
}
