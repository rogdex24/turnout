import { Blur, Canvas, Group, LinearGradient, Paint, Text as SkiaText, useFont, vec } from "@shopify/react-native-skia";
import { colors } from "@turnout/design-tokens";
import { useEffect, useState } from "react";
import { View } from "react-native";
import {
  Easing,
  type SharedValue,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";
import { DISPLAY_FACE_METRICS } from "../typography";
import { fade, LIGHT } from "./light";

const c = colors.dark;
/** Room around the letters for the blur, in dp. */
const BLEED = 20;
const LINE = 0.86;
const LINE_MS = 620;
const STAGGER_MS = 110;

export interface BlurHeadlineProps {
  /** One entry per line, as it should break. It is set in capitals. */
  lines: readonly string[];
  /** The tallest the letters may be. They are otherwise as large as the longest line allows. */
  maxSize?: number;
  delay?: number;
}

/**
 * A headline in the display face, on the stage only. Each line comes out of a blur a moment after the one above it, then a light runs
 * through the letters once. It is drawn, so the wrapper carries the words for screen readers; the size fits the width and never cuts.
 */
export function BlurHeadline({ lines, maxSize = 88, delay = 0 }: BlurHeadlineProps) {
  const [width, setWidth] = useState(0);
  const still = useReducedMotion();
  const probe = useFont(require("@expo-google-fonts/big-shoulders/900Black/BigShoulders_900Black.ttf"), 100);
  const words = lines.map((line) => line.toUpperCase());
  const widest = probe ? Math.max(1, ...words.map((line) => probe.measureText(line).width)) : 0;
  const size = widest > 0 && width > 0 ? Math.min(maxSize, Math.floor((width / widest) * 99)) : 0;
  const total = LINE_MS + STAGGER_MS * (lines.length - 1);
  const p = useSharedValue(0);
  const shine = useSharedValue(0);
  const key = lines.join("\n");
  // biome-ignore lint/correctness/useExhaustiveDependencies: new words play again
  useEffect(() => {
    if (size === 0) return;
    p.set(0);
    shine.set(0);
    p.set(withDelay(delay, withTiming(1, { duration: still ? 250 : total, easing: Easing.linear })));
    if (!still) shine.set(withDelay(delay + total * 0.7, withTiming(1, { duration: 1300, easing: Easing.inOut(Easing.quad) })));
  }, [size > 0, key, still]);
  // Before it is measured it holds a likely height, so what is under it does not jump far.
  const lineHeight = (size || maxSize * 0.8) * LINE;
  const height = lineHeight * lines.length + maxSize * 0.06;
  return (
    <View
      accessible
      accessibilityRole="header"
      accessibilityLabel={lines.join(" ")}
      onLayout={(e) => setWidth(e.nativeEvent.layout.width)}
      style={{ height }}
    >
      {size > 0 ? (
        <Canvas style={{ position: "absolute", left: -BLEED, top: -BLEED, width: width + BLEED * 2, height: height + BLEED * 2 }}>
          {words.map((line, i) => (
            <Line
              key={line}
              text={line}
              index={i}
              size={size}
              y={BLEED + lineHeight * i + size * DISPLAY_FACE_METRICS.capHeight}
              width={width}
              p={p}
              shine={shine}
              total={total}
              still={still}
            />
          ))}
        </Canvas>
      ) : null}
    </View>
  );
}

interface LineProps {
  text: string;
  index: number;
  size: number;
  y: number;
  width: number;
  p: SharedValue<number>;
  shine: SharedValue<number>;
  total: number;
  still: boolean;
}

function Line({ text, index, size, y, width, p, shine, total, still }: LineProps) {
  const font = useFont(require("@expo-google-fonts/big-shoulders/900Black/BigShoulders_900Black.ttf"), size);
  const at = useDerivedValue(() => {
    if (still) return p.get();
    const own = Math.max(0, Math.min(1, (p.get() * total - index * STAGGER_MS) / LINE_MS));
    return 1 - (1 - own) ** 3;
  });
  const blur = useDerivedValue(() => (still ? 0 : (1 - at.get()) * 16));
  const move = useDerivedValue(() => [{ translateY: still ? 0 : (1 - at.get()) * size * 0.3 }]);
  const band = width * 0.5;
  const start = useDerivedValue(() => vec(-band * 1.6 + shine.get() * (width + band * 3.2), 0));
  const end = useDerivedValue(() => vec(-band * 0.6 + shine.get() * (width + band * 3.2), size * 0.5));
  if (!font) return null;
  const [hot, mid] = LIGHT;
  return (
    <Group
      opacity={at}
      transform={move}
      layer={
        <Paint>
          <Blur blur={blur} />
        </Paint>
      }
    >
      <SkiaText x={BLEED} y={y} text={text} font={font}>
        <LinearGradient
          start={start}
          end={end}
          colors={[c.onPhoto, hot, fade(mid, 1), hot, c.onPhoto]}
          positions={[0, 0.35, 0.5, 0.65, 1]}
        />
      </SkiaText>
    </Group>
  );
}
