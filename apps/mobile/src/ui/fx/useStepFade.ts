import { createContext, use, useEffect, useRef } from "react";
import { Easing, ReduceMotion, type SharedValue, useSharedValue, withDelay, withTiming } from "react-native-reanimated";

const OUT_MS = 130;
/** The next step is asked for this much later. It takes a moment to be drawn, and the last of the fade covers that. */
const ASK_MS = 60;
const IN_MS = 200;
/** The next step is brought in by then, even if the phone never said that it is up. */
const LATEST_MS = 400;
/** A fade is not travel, so it plays with Reduce Motion too. */
const FADE = { easing: Easing.out(Easing.quad), reduceMotion: ReduceMotion.Never } as const;

type Leave = (then: () => void) => void;
const LeaveContext = createContext<Leave>((then) => then());

/** Fades the words of the step on screen out, then does `then`, which must open another step. */
export const useLeave = (): Leave => use(LeaveContext);
export const LeaveProvider = LeaveContext.Provider;

/**
 * How one step of a flow gives way to the next, forward and back: what is on screen goes out quickly, and the next, named by `at`, comes
 * in once the phone has put it up and calls `arrived`. So two steps are never seen through each other, and the stage behind them does
 * not blink.
 */
export function useStepFade(at: string): { shown: SharedValue<number>; leave: Leave; arrived: () => void } {
  const shown = useSharedValue(1);
  const leaving = useRef(false);
  useEffect(() => {
    leaving.current = false;
    shown.set(withDelay(LATEST_MS, withTiming(1, { duration: IN_MS, ...FADE }), ReduceMotion.Never));
  }, [at, shown]);
  const arrived = () => shown.set(withTiming(1, { duration: IN_MS, ...FADE }));
  const leave: Leave = (then) => {
    if (leaving.current) return;
    leaving.current = true;
    shown.set(withTiming(0, { duration: OUT_MS, ...FADE }));
    setTimeout(then, ASK_MS);
  };
  return { shown, leave, arrived };
}
