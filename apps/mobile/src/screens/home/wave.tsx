import { type ReactNode, useLayoutEffect, useRef } from "react";
import Animated, {
  Easing,
  ReduceMotion,
  type SharedValue,
  useAnimatedStyle,
  useReducedMotion,
  useSharedValue,
  withDelay,
  withTiming,
} from "react-native-reanimated";

/** One row takes this long to come up, each starts this long after the one above, and past `LAST` they start together. */
const ROW_MS = 620;
const STAGGER_MS = 85;
const LAST = 6;
const ALL_MS = ROW_MS + STAGGER_MS * LAST;
const LEAVE_MS = 180;
/** How much light a row keeps while others take its place, so the list is never dark between two filters. */
const DIMMED = 0.55;
/** A fade is not travel, so it plays with Reduce Motion too; `WaveRow` then leaves the movement out. */
const FADES = { reduceMotion: ReduceMotion.Never } as const;

export interface Wave {
  /** 0 to 1 over the whole wave: each row reads its own part of it. */
  arrive: SharedValue<number>;
  /** 0 to 1: the rows on screen step back while others are on their way. */
  leave: SharedValue<number>;
  /** The rows begin at half light: others were in their place, or the page can be opened on them. */
  over: SharedValue<boolean>;
}

export interface WaveOptions {
  /** What the rows show. When it changes, new rows come up. */
  on: string;
  /** The last rows are up while the new ones load. */
  standIn?: boolean;
  /** The screen draws smoothly, so the entrance can begin. Nothing shows before. */
  settled: boolean;
  /** The rows are there to be shown. */
  ready?: boolean;
  /** The page can be opened with its rows drawn: they wait at half light, so its first frame is not empty. */
  lit?: boolean;
  /** The first wave starts this long after the entrance began, or at once if the rows were later than that. */
  delay: number;
}

/**
 * Rows that come up one after another when `on` changes, and step back while the old ones stand in for the new. New rows take the place
 * of old ones at the same light, so the change is a movement and never a dark list. The wave belongs to the
 * list, not to a row, so a row drawn later by scrolling or paging is simply there. Every change ends with the rows whole, however
 * quickly the filters are changed.
 */
export function useWave({ on, standIn = false, settled, ready = true, lit = false, delay }: WaveOptions): Wave {
  const arrive = useSharedValue(0);
  const leave = useSharedValue(0);
  const over = useSharedValue(lit);
  const shown = useRef<string | null>(null);
  const began = useRef<number | null>(null);
  useLayoutEffect(() => {
    if (!settled) return;
    began.current ??= performance.now();
    if (!ready) return;
    if (standIn || shown.current === on) {
      leave.set(withTiming(standIn ? 1 : 0, { duration: LEAVE_MS, easing: Easing.out(Easing.quad), ...FADES }));
      return;
    }
    const wait = shown.current === null ? Math.max(0, began.current + delay - performance.now()) : 0;
    over.set(lit || shown.current !== null);
    shown.current = on;
    leave.set(withTiming(0, { duration: LEAVE_MS * 2, easing: Easing.out(Easing.quad), ...FADES }));
    arrive.set(0);
    arrive.set(withDelay(wait, withTiming(1, { duration: ALL_MS, easing: Easing.linear, ...FADES }), ReduceMotion.Never));
  }, [on, standIn, settled, ready, lit, delay, arrive, leave, over]);
  return { arrive, leave, over };
}

/** How bright a row is, `own` of the way up and `gone` of the way back. A row that takes another's place never starts from black. */
export function rowLight(own: number, gone: number, over: boolean, kept: boolean): number {
  "worklet";
  const from = over ? (kept ? 1 : DIMMED) : 0;
  return Math.min(from + (1 - from) * Math.min(1, own * 2.2), 1 - (1 - DIMMED) * gone);
}

export interface WaveRowProps {
  wave: Wave;
  /** Its place from the top. */
  index: number;
  /** Bad news only fades: an error does not rise. */
  still?: boolean;
  /** It is in the last list too, in this place: it stays there. */
  kept?: boolean;
  className?: string;
  children: ReactNode;
}

/** One row of a wave: it rises from a little below and settles. */
export function WaveRow({ wave, index, still = false, kept = false, className, children }: WaveRowProps) {
  const reduced = useReducedMotion();
  const { arrive, leave, over } = wave;
  const flat = still || reduced;
  const style = useAnimatedStyle(() => {
    const start = flat ? 0 : Math.min(index, LAST) * STAGGER_MS;
    const own = Math.max(0, Math.min(1, (arrive.get() * ALL_MS - start) / ROW_MS));
    const gone = leave.get();
    const opacity = rowLight(own, gone, over.get(), kept);
    if (flat) return { opacity };
    const away = kept && over.get() ? 0 : (1 - own) ** 3;
    return {
      opacity,
      transform: [{ translateY: away * 30 + gone * 6 }, { scale: 1 - away * 0.02 - gone * 0.02 }],
    };
  });
  return (
    <Animated.View className={className} style={style}>
      {children}
    </Animated.View>
  );
}
