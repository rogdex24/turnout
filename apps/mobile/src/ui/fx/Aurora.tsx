import { Canvas, Circle, Fill, Group, Shader, Skia } from "@shopify/react-native-skia";
import { colors } from "@turnout/design-tokens";
import { type ReactNode, useState } from "react";
import { type LayoutChangeEvent, View } from "react-native";
import { type SharedValue, useDerivedValue } from "react-native-reanimated";
import { LIGHT, rgb } from "./light";
import { AURORA } from "./shaders";
import { useLoopClock } from "./useLoopClock";

/** The light is soft, so it is drawn at this share of the size and stretched: a quarter of the work, and no eye can tell. */
const DRAWN = 0.5;
const GROUND = rgb(colors.dark.stage);

const COLORS = { hot: rgb(LIGHT[0]), mid: rgb(LIGHT[1]), deep: rgb(LIGHT[2]), ground: GROUND };

export interface AuroraProps {
  /** How far the light reaches, 0 (dark) to 1 (the whole box). */
  level: SharedValue<number>;
  /** Where it comes from, as a share of the box: 0.5, 1 is the middle of the bottom edge. */
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** Cuts a round hole in the middle of the light, this wide in dp from its centre, with a ring of light on its edge: a way through. */
  iris?: SharedValue<number>;
  /** Still while its screen is covered. */
  on?: boolean;
  /** Seconds until it comes to rest. Without it, it never does. */
  rest?: number;
  className?: string;
}

/** The living light behind the stage. It fills its parent and takes no touches. */
export function Aurora({ level, x, y, iris, on = true, rest, className = "absolute inset-0" }: AuroraProps) {
  const [box, setBox] = useState({ width: 0, height: 0 });
  const t = useLoopClock(on, rest);
  const width = box.width * DRAWN;
  const height = box.height * DRAWN;
  const uniforms = useDerivedValue(() => ({
    size: [width, height],
    t: t.get(),
    level: level.get(),
    origin: [x.get(), y.get()],
    ...COLORS,
  }));
  const fill = (
    <Fill>
      <Shader source={AURORA} uniforms={uniforms} />
    </Fill>
  );
  return (
    <View
      className={className}
      pointerEvents="none"
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
      onLayout={(event: LayoutChangeEvent) => setBox(event.nativeEvent.layout)}
    >
      {width > 0 ? (
        <Canvas style={{ width, height, transformOrigin: "top left", transform: [{ scale: 1 / DRAWN }] }}>
          {iris ? (
            <Iris r={iris} cx={width / 2} cy={height / 2}>
              {fill}
            </Iris>
          ) : (
            fill
          )}
        </Canvas>
      ) : null}
    </View>
  );
}

const [hot, mid] = LIGHT;

function Iris({ r, cx, cy, children }: { r: SharedValue<number>; cx: number; cy: number; children: ReactNode }) {
  const inner = useDerivedValue(() => r.get() * DRAWN);
  const hole = useDerivedValue(() => Skia.PathBuilder.Make().addCircle(cx, cy, Math.max(0.01, inner.get())).build());
  const ring = useDerivedValue(() => Math.min(16, inner.get() * 0.5));
  const outer = useDerivedValue(() => inner.get() + ring.get());
  return (
    <>
      <Group clip={hole} invertClip>
        {children}
        <Circle cx={cx} cy={cy} r={outer} style="stroke" strokeWidth={ring} color={mid} />
      </Group>
      <Circle cx={cx} cy={cy} r={inner} style="stroke" strokeWidth={ring} color={hot} />
    </>
  );
}
