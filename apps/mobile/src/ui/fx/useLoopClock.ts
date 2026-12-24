import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { type SharedValue, useFrameCallback, useReducedMotion, useSharedValue } from "react-native-reanimated";

/** How long the light of a page someone stays on moves before it comes to rest. */
export const PAGE_REST = 6;
/** The last part of that, over which it slows to a stop. */
const SLOWING_MS = 2000;

/**
 * Seconds that pass only while `on`, the app is in front and Reduce Motion is off. It ticks 30 times a second, enough for slow light.
 * With `rest` it slows to a stop after that many seconds, and starts again the next time it is turned on.
 */
export function useLoopClock(on = true, rest?: number): SharedValue<number> {
  const seconds = useSharedValue(0);
  const pending = useSharedValue(0);
  const age = useSharedValue(0);
  const still = useReducedMotion();
  const [front, setFront] = useState(() => AppState.currentState !== "background");
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => setFront(state === "active"));
    return () => sub.remove();
  }, []);
  const running = on && front && !still;
  const loop = useFrameCallback((frame) => {
    const waited = pending.get() + Math.min(frame.timeSincePreviousFrame ?? 0, 64);
    if (waited < 30) return pending.set(waited);
    pending.set(0);
    age.set(age.get() + waited);
    const speed = rest === undefined ? 1 : Math.max(0, Math.min(1, (rest * 1000 - age.get()) / SLOWING_MS));
    seconds.set(seconds.get() + (waited / 1000) * speed);
  }, false);
  useEffect(() => {
    age.set(0);
    loop.setActive(running);
    const timer = running && rest !== undefined ? setTimeout(() => loop.setActive(false), rest * 1000) : undefined;
    return () => {
      clearTimeout(timer);
      loop.setActive(false);
    };
  }, [loop, running, rest, age]);
  return seconds;
}
