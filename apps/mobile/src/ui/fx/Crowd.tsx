import { Canvas, Circle, Group, LinearGradient, Mask, Rect, RoundedRect, vec } from "@shopify/react-native-skia";
import { colors } from "@turnout/design-tokens";
import { useEffect } from "react";
import {
  type SharedValue,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withSpring,
  withTiming,
} from "react-native-reanimated";
import { fade, LIGHT } from "./light";
import { useLoopClock } from "./useLoopClock";

const c = colors.dark;
const [hot, , deep] = LIGHT;
/** From the back row to the front: figures across, their scale, how high their heads stand, and their tone. */
const ROWS = [
  { across: 9, scale: 0.62, top: 0.12, color: fade(deep, 1), rim: 0.5 },
  { across: 7, scale: 0.82, top: 0.3, color: c.stageRaised, rim: 0.35 },
  { across: 5, scale: 1.08, top: 0.5, color: c.stage, rim: 0.2 },
] as const;

/** People made of the mark's own shapes, turning up row by row with the light behind them, and gone into the dark at the feet. The one in the middle is you. */
export function Crowd({ width, height, on }: { width: number; height: number; on: boolean }) {
  const t = useLoopClock(on);
  return (
    <Canvas style={{ width, height }} pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      <Mask
        mode="alpha"
        mask={
          <Rect x={0} y={0} width={width} height={height}>
            <LinearGradient start={vec(0, height * 0.66)} end={vec(0, height)} colors={[c.stage, fade(c.stage, 0)]} />
          </Rect>
        }
      >
        {ROWS.flatMap((row, r) =>
          Array.from({ length: row.across }, (_, i) => {
            const offset = i - (row.across - 1) / 2;
            return (
              <Figure
                // biome-ignore lint/suspicious/noArrayIndexKey: everyone keeps their place
                key={`${r}-${i}`}
                on={on}
                t={t}
                x={width / 2 + offset * (width / (row.across - 1.2))}
                y={height * row.top + Math.abs(offset) * 5}
                unit={(width / 11) * row.scale}
                delay={r * 130 + Math.abs(offset) * 70}
                beat={r * 1.7 + i * 0.9}
                color={r === 2 && offset === 0 ? c.onPhoto : row.color}
                rim={r === 2 && offset === 0 ? 0 : row.rim}
                floor={height}
              />
            );
          }),
        )}
      </Mask>
    </Canvas>
  );
}

interface FigureProps {
  on: boolean;
  t: SharedValue<number>;
  x: number;
  y: number;
  unit: number;
  delay: number;
  beat: number;
  color: string;
  rim: number;
  floor: number;
}

function Figure({ on, t, x, y, unit, delay, beat, color, rim, floor }: FigureProps) {
  const still = useReducedMotion();
  const up = useSharedValue(0);
  useEffect(() => {
    if (still) up.set(withTiming(on ? 1 : 0, { duration: 250 }));
    else up.set(on ? withDelay(delay, withSpring(1, { damping: 13, stiffness: 120, mass: 1 })) : withTiming(0, { duration: 260 }));
  }, [on, still, delay, up]);
  const place = useDerivedValue(() => [
    { translateX: x },
    { translateY: y + (still ? 0 : (1 - up.get()) * (floor - y + unit * 2)) + Math.sin(t.get() * 2.6 + beat) * unit * 0.07 },
  ]);
  const head = unit * 0.62;
  return (
    <Group transform={place} opacity={still ? up : 1}>
      <Circle cx={0} cy={0} r={head} color={color} />
      <RoundedRect x={-unit * 0.85} y={head * 1.2} width={unit * 1.7} height={floor} r={unit * 0.8} color={color} />
      {rim > 0 ? (
        <>
          <Circle cx={0} cy={0} r={head - 0.7} style="stroke" strokeWidth={1.4}>
            <LinearGradient start={vec(0, -head)} end={vec(0, head * 0.3)} colors={[fade(hot, rim), fade(hot, 0)]} />
          </Circle>
          <RoundedRect x={-unit * 0.85} y={head * 1.2} width={unit * 1.7} height={floor} r={unit * 0.8} style="stroke" strokeWidth={1.4}>
            <LinearGradient start={vec(0, head * 1.2)} end={vec(0, head * 2.4)} colors={[fade(hot, rim), fade(hot, 0)]} />
          </RoundedRect>
        </>
      ) : null}
    </Group>
  );
}
