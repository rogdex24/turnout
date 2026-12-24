import type { ReactNode } from "react";
import { Gesture } from "react-native-gesture-handler";
import {
  SensorType,
  type SharedValue,
  useAnimatedReaction,
  useAnimatedSensor,
  useDerivedValue,
  useReducedMotion,
  useSharedValue,
  withSpring,
} from "react-native-reanimated";
import { useLoopClock } from "./useLoopClock";

const MOST = 0.42;
const clamp = (v: number, most: number) => {
  "worklet";
  return Math.max(-most, Math.min(most, v));
};

export interface Tilt {
  /** Left to right and top to bottom, about -0.6 to 0.6 radians. */
  x: SharedValue<number>;
  y: SharedValue<number>;
  /** Seconds, for a face that also moves by itself. */
  t: SharedValue<number>;
  /** Put this on a GestureDetector around the thing that tilts: a drag turns it, letting go springs it back. */
  drag: ReturnType<typeof Gesture.Pan>;
  /** Draw this inside the thing that tilts. It listens to the phone's motion and is there only while that is wanted. */
  sense: ReactNode;
}

type Held = SharedValue<{ roll: number; pitch: number } | null>;

/** The motion sensor runs as long as this is mounted. */
function Sense({ held }: { held: Held }) {
  const { sensor } = useAnimatedSensor(SensorType.ROTATION, { interval: 33 });
  useAnimatedReaction(
    () => sensor.get(),
    ({ roll, pitch }) => held.set({ roll, pitch }),
  );
  return null;
}

/** How far the phone has turned from how it was held when the card came up. That drifts to wherever it is held now. */
const lean = (now: number | undefined, rest: SharedValue<number | null>, gain: number) => {
  "worklet";
  if (now === undefined) return 0;
  const from = rest.get() ?? now;
  rest.set(from + (now - from) * 0.01);
  return clamp((now - from) * gain, MOST);
};

/** How a card leans: with the phone in the hand, with a finger dragging it, and a slow sway of its own. Reduce Motion keeps only the drag. With `rest` the sway stops after that many seconds. */
export function useTilt(on = true, rest?: number): Tilt {
  const still = useReducedMotion();
  const held: Held = useSharedValue<{ roll: number; pitch: number } | null>(null);
  const t = useLoopClock(on, rest);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const restRoll = useSharedValue<number | null>(null);
  const restPitch = useSharedValue<number | null>(null);
  const x = useDerivedValue(() => {
    if (still || !on) return dragX.get();
    return clamp(lean(held.get()?.roll, restRoll, 0.9) + dragX.get() + 0.09 * Math.sin(t.get() * 0.9), 0.7);
  });
  const y = useDerivedValue(() => {
    if (still || !on) return dragY.get();
    return clamp(lean(held.get()?.pitch, restPitch, 0.7) + dragY.get() + 0.05 * Math.cos(t.get() * 0.7), 0.6);
  });
  const drag = Gesture.Pan()
    .onUpdate((event) => {
      dragX.set(clamp(event.translationX / 260, 0.7));
      dragY.set(clamp(-event.translationY / 320, 0.5));
    })
    .onFinalize(() => {
      dragX.set(withSpring(0, { damping: 9, stiffness: 90, mass: 1 }));
      dragY.set(withSpring(0, { damping: 9, stiffness: 90, mass: 1 }));
    });
  return { x, y, t, drag, sense: on && !still ? <Sense held={held} /> : null };
}
