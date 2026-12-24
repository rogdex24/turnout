import { useEffect, useState } from "react";
import { useFrameCallback, useSharedValue } from "react-native-reanimated";
import { scheduleOnRN } from "react-native-worklets";

/** Give up waiting after this long: a slow phone still gets the opening, only less smooth. */
const LONGEST_MS = 1400;

/**
 * True once the screen draws smoothly. The first frames after launch are spent building the light, and an opening that starts then is
 * over before anyone sees it.
 */
export function useSettled(on = true): boolean {
  const [settled, setSettled] = useState(!on);
  const calm = useSharedValue(0);
  const loop = useFrameCallback((frame) => {
    const gap = frame.timeSincePreviousFrame;
    calm.set(gap !== null && gap < 40 ? calm.get() + 1 : 0);
    if (calm.get() === 5) scheduleOnRN(setSettled, true);
  }, on);
  useEffect(() => {
    if (settled) return loop.setActive(false);
    const timer = setTimeout(() => setSettled(true), LONGEST_MS);
    return () => clearTimeout(timer);
  }, [settled, loop]);
  return settled;
}

/** Does `then` once, when the screen draws smoothly after this is mounted. For a motion that follows heavy drawing, which would eat it. */
export function WhenCalm({ then }: { then: () => void }): null {
  const calm = useSettled();
  // biome-ignore lint/correctness/useExhaustiveDependencies: it goes once, when the frames are calm
  useEffect(() => {
    if (calm) then();
  }, [calm]);
  return null;
}
