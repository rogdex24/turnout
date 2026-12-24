import { useIsFocused } from "expo-router";
import { createContext, type ReactNode, use, useEffect, useState } from "react";
import { View } from "react-native";
import { Easing, type SharedValue, useDerivedValue, useSharedValue, withTiming } from "react-native-reanimated";
import { ScopedTheme } from "uniwind";
import { Aurora } from "./Aurora";
import { Ripple } from "./Ripple";

/** Where the light stands for one screen or one beat. */
export interface Scene {
  level: number;
  x?: number;
  y?: number;
}

interface StageLight {
  level: SharedValue<number>;
  /** Added to `level` while a finger is moving something, such as the slide to come in. */
  push: SharedValue<number>;
  set: (scene: Scene, ms?: number) => void;
  /** Something went right: rings of light open from this point (shares of the screen) over the whole flow. */
  ripple: (x: number, y: number) => void;
}

const StageContext = createContext<StageLight | null>(null);
const FLOW = Easing.bezier(0.3, 0, 0.1, 1);

export interface StageProps {
  children: ReactNode;
  on?: boolean;
  /** Seconds until the light comes to rest. Without it, it never does. */
  rest?: number;
  /** Where the light waits in the dark before the first scene. Without it, it comes from the foot of the page. */
  start?: Pick<Scene, "x" | "y">;
}

/**
 * The dark stage: one light behind a whole flow. Screens are drawn over it with a clear ground and say where the light stands
 * (`useScene`), so it flows from step to step instead of being cut. Everything on it takes the dark palette in both themes.
 */
export function Stage({ children, on = true, rest, start }: StageProps) {
  const base = useSharedValue(0);
  const push = useSharedValue(0);
  const x = useSharedValue(start?.x ?? 0.5);
  const y = useSharedValue(start?.y ?? 1.05);
  const [wave, setWave] = useState<{ x: number; y: number } | null>(null);
  const ripple = (atX: number, atY: number) => setWave({ x: atX, y: atY });
  const level = useDerivedValue(() => base.get() + push.get());
  const set = (scene: Scene, ms = 1100) => {
    const timing = { duration: ms, easing: FLOW };
    base.set(withTiming(scene.level, timing));
    push.set(withTiming(0, timing));
    x.set(withTiming(scene.x ?? 0.5, timing));
    y.set(withTiming(scene.y ?? 1.05, timing));
  };
  return (
    <ScopedTheme theme="dark">
      <StageContext value={{ level, push, set, ripple }}>
        <View className="flex-1 bg-stage">
          <Aurora level={level} x={x} y={y} on={on} rest={rest} />
          {children}
          {wave ? <Ripple {...wave} onDone={() => setWave(null)} /> : null}
        </View>
      </StageContext>
    </ScopedTheme>
  );
}

/** The stage a screen stands on, or null where there is none (Settings shows the same forms on the plain page). */
export function useStage(): StageLight | null {
  return use(StageContext);
}

/** Moves the light to this screen's place each time the screen comes to the front. */
export function useScene(scene: Scene): void {
  const stage = useStage();
  const focused = useIsFocused();
  const { level, x, y } = scene;
  const set = stage?.set;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `set` only writes shared values; a new function each render must not move the light again
  useEffect(() => {
    if (focused) set?.({ level, x, y });
  }, [focused, level, x, y]);
}

/** The ground of a page that is shown both on the stage and as a plain page: clear over the light, the page color elsewhere. */
export function useGround(): string {
  return useStage() ? "bg-transparent" : "bg-bg";
}
