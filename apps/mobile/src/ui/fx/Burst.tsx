import { Canvas, Circle, Group } from "@shopify/react-native-skia";
import { colors } from "@turnout/design-tokens";
import { useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { Easing, type SharedValue, useDerivedValue, useReducedMotion, useSharedValue, withTiming } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";
import { LIGHT } from "./light";

const { onPhoto } = colors.dark;
const COUNT = 14;
const SIZE = 140;
const MS = 700;

export interface BurstProps {
  on: boolean;
  /** What it holds was put there by the tap itself, so it plays on the first draw too. */
  fresh?: boolean;
  /** How much further the sparks fly, for something larger than a button. */
  scale?: number;
  children: React.ReactNode;
}

/** Sparks thrown from behind its child each time `on` turns true. Nothing on the first draw, on turning off, or with Reduce Motion. */
export function Burst({ on, fresh = false, scale = 1, children }: BurstProps) {
  const still = useReducedMotion();
  const was = useRef(on && !fresh);
  const [playing, setPlaying] = useState(0);
  useEffect(() => {
    const turnedOn = on && !was.current;
    was.current = on;
    if (turnedOn && !still) setPlaying((n) => n + 1);
  }, [on, still]);
  return (
    <View>
      {playing > 0 ? (
        <View className="absolute inset-0 items-center justify-center" pointerEvents="none" testID="burst">
          <Sparks key={playing} scale={scale} onDone={() => setPlaying(0)} />
        </View>
      ) : null}
      {children}
    </View>
  );
}

function Sparks({ scale, onDone }: { scale: number; onDone: () => void }) {
  const p = useSharedValue(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: played once, on mount
  useEffect(() => {
    p.set(
      withTiming(1, { duration: MS, easing: Easing.out(Easing.cubic) }, (finished) => {
        if (finished) scheduleOnRN(onDone);
      }),
    );
  }, [p]);
  const size = SIZE * scale;
  return (
    <Canvas style={{ position: "absolute", width: size, height: size }}>
      <Group transform={[{ translateX: size / 2 }, { translateY: size / 2 }, { scale }]}>
        {Array.from({ length: COUNT }, (_, i) => (
          // biome-ignore lint/suspicious/noArrayIndexKey: the sparks never change places
          <Spark key={i} index={i} p={p} color={i % 3 === 0 ? onPhoto : LIGHT[i % 3 === 1 ? 0 : 1]} />
        ))}
      </Group>
    </Canvas>
  );
}

function Spark({ index, p, color }: { index: number; p: SharedValue<number>; color: string }) {
  // Every other one flies shorter and is smaller, so the ring does not read as a ring.
  const far = index % 2 === 0;
  const angle = (index / COUNT) * Math.PI * 2 + (far ? 0 : 0.16);
  const reach = far ? 58 : 38;
  const cx = useDerivedValue(() => Math.cos(angle) * (14 + (reach - 14) * p.get()));
  const cy = useDerivedValue(() => Math.sin(angle) * (14 + (reach - 14) * p.get()) + 10 * p.get() * p.get());
  const r = useDerivedValue(() => (far ? 4 : 2.6) * (1 - p.get()));
  return <Circle cx={cx} cy={cy} r={r} color={color} />;
}
