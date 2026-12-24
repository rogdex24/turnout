import { sizes, springs } from "@turnout/design-tokens";
import { Heart } from "phosphor-react-native";
import { useEffect, useEffectEvent, useState } from "react";
import { AccessibilityInfo, Animated, View } from "react-native";
import { Burst } from "@/ui/fx/Burst";
import { fade, LIGHT } from "@/ui/fx/light";
import { useColors } from "@/ui/theme";

/** DESIGN.md `base`: the heart holds this long, then fades out over the same. */
const BASE_MS = 250;
const SIZE = sizes.hitMin * 2;
/** The light around the heart. */
const GLOW = SIZE * 2.6;
const [hot, mid] = LIGHT;

export interface HeartBurstProps {
  x: number;
  y: number;
  onDone: () => void;
}

/** The filled heart a double tap pops where the finger was, in its own light and sparks (DESIGN.md, Reels). With Reduce Motion it only fades. */
export function HeartBurst({ x, y, onDone }: HeartBurstProps) {
  const colors = useColors();
  const [scale] = useState(() => new Animated.Value(0));
  const [opacity] = useState(() => new Animated.Value(1));
  const done = useEffectEvent(onDone);

  useEffect(() => {
    let live = true;
    let run: Animated.CompositeAnimation | null = null;
    AccessibilityInfo.isReduceMotionEnabled()
      .catch(() => false)
      .then((reduceMotion) => {
        if (!live) return;
        if (reduceMotion) scale.setValue(1);
        const fade = Animated.timing(opacity, { toValue: 0, delay: BASE_MS, duration: BASE_MS, useNativeDriver: true });
        run = reduceMotion
          ? fade
          : Animated.sequence([Animated.spring(scale, { toValue: 1, ...springs.snappy, useNativeDriver: true }), fade]);
        run.start(({ finished }) => {
          if (finished) done();
        });
      });
    return () => {
      live = false;
      run?.stop();
    };
  }, [scale, opacity]);

  return (
    <Animated.View
      pointerEvents="none"
      importantForAccessibility="no-hide-descendants"
      style={{ position: "absolute", left: x - SIZE / 2, top: y - SIZE / 2, opacity, transform: [{ scale }] }}
      testID="reel-heart-burst"
    >
      <View
        className="absolute"
        style={{
          left: (SIZE - GLOW) / 2,
          top: (SIZE - GLOW) / 2,
          width: GLOW,
          height: GLOW,
          backgroundImage: `radial-gradient(circle closest-side, ${fade(hot, 0.6)}, ${fade(mid, 0.35)} 45%, ${fade(mid, 0)})`,
        }}
      />
      <Burst on fresh>
        <Heart size={SIZE} weight="fill" color={colors.onPhoto} />
      </Burst>
    </Animated.View>
  );
}
