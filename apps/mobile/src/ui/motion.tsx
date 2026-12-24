import { motion, springs } from "@turnout/design-tokens";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, type StyleProp, View, type ViewStyle } from "react-native";

/**
 * The app's motion vocabulary (DESIGN.md, Mobile app, Motion): `enter`, `reveal`, `celebrate`, `swap` and `pop` live here, `press` is
 * `primitives/press.tsx`. A screen uses these and never its own spring or duration. Each that travels waits for the Reduce Motion
 * setting before it moves, so nothing slips past it, and all animate only opacity and transform on the native driver.
 */

const EASE_OUT = Easing.bezier(0.2, 0.8, 0.2, 1);

const reduceMotionOn = () => AccessibilityInfo.isReduceMotionEnabled().catch(() => false);

interface ArriveProps {
  children: ReactNode;
  className?: string;
  testID?: string;
}

/** Fades in while rising `offset` on `spring`, after `delay`. With Reduce Motion it only fades, at once. */
function Arrive({ children, className, testID, offset, spring, delay }: ArriveProps & { offset: number; spring: object; delay: number }) {
  const [opacity] = useState(() => new Animated.Value(0));
  const [rise] = useState(() => new Animated.Value(offset));
  useEffect(() => {
    let live = true;
    let run: Animated.CompositeAnimation | null = null;
    void reduceMotionOn().then((reduce) => {
      if (!live) return;
      if (reduce) rise.setValue(0);
      const fade = Animated.timing(opacity, {
        toValue: 1,
        duration: motion.fadeMs,
        delay: reduce ? 0 : delay,
        easing: EASE_OUT,
        useNativeDriver: true,
      });
      run = reduce ? fade : Animated.parallel([fade, Animated.spring(rise, { toValue: 0, ...spring, delay, useNativeDriver: true })]);
      run.start();
    });
    return () => {
      live = false;
      run?.stop();
    };
  }, [opacity, rise, spring, delay]);
  return (
    <Animated.View className={className} testID={testID} style={{ opacity, transform: [{ translateY: rise }] }}>
      {children}
    </Animated.View>
  );
}

/** `enter`: a section or sheet arriving. */
export function Enter(props: ArriveProps) {
  return <Arrive {...props} offset={motion.enterOffset} spring={springs.gentle} delay={0} />;
}

/** `reveal`: an item appearing in a list, staggered by its `index`. Past the first `revealCap` items they all start together. */
export function Reveal({ index, ...props }: ArriveProps & { index: number }) {
  const delay = Math.min(index, motion.revealCap - 1) * motion.revealStaggerMs;
  return <Arrive {...props} offset={motion.revealOffset} spring={springs.reveal} delay={delay} />;
}

/**
 * `celebrate`: a milestone. Returns the style for the thing that pops and the function that plays it with its haptic moment
 * (the moment itself stays silent with Reduce Motion). With Reduce Motion nothing scales.
 */
export function useCelebrate(): { style: StyleProp<ViewStyle>; celebrate: (moment: () => void) => void } {
  const [scale] = useState(() => new Animated.Value(1));
  const celebrate = (moment: () => void) => {
    moment();
    void reduceMotionOn().then((reduce) => {
      if (reduce) return;
      Animated.sequence([
        Animated.spring(scale, { toValue: motion.celebrateScale, ...springs.snappy, useNativeDriver: true }),
        Animated.spring(scale, { toValue: 1, ...springs.snappy, useNativeDriver: true }),
      ]).start();
    });
  };
  return { style: { transform: [{ scale }] }, celebrate };
}

/** Where a fade starts. At exactly 0 both phones leave the view out of the accessibility tree, and its live region goes unsaid. */
const FADE_FROM = 0.02;

/** Fades in over `swapMs`, after `delay`. The same with Reduce Motion: a fade does not travel. */
export function FadeIn({ children, className, testID, delay = 0 }: ArriveProps & { delay?: number }) {
  const [opacity] = useState(() => new Animated.Value(FADE_FROM));
  useEffect(() => {
    const run = Animated.timing(opacity, { toValue: 1, duration: motion.swapMs, delay, easing: EASE_OUT, useNativeDriver: true });
    run.start();
    return () => run.stop();
  }, [opacity, delay]);
  return (
    <Animated.View className={className} testID={testID} style={{ opacity }}>
      {children}
    </Animated.View>
  );
}

/** A loading placeholder: in the tree from the start for screen readers, on screen only when the wait is long enough to notice. */
export function Waiting(props: ArriveProps) {
  return <FadeIn {...props} delay={motion.waitMs} />;
}

interface SwapProps extends ArriveProps {
  /** Which state is showing. When it changes, the children are drawn again and fade in. */
  on: string | number | boolean;
}

/** `swap`: what takes another's place fades in there. The first draw is still, and null children draw nothing, not an empty box. */
export function Swap({ on, children, ...props }: SwapProps) {
  const [first, setFirst] = useState<SwapProps["on"] | null>(on);
  if (first !== null && first !== on) setFirst(null);
  if (children === null || children === undefined || children === false) return null;
  if (first !== null) {
    return (
      <View key={String(on)} {...props}>
        {children}
      </View>
    );
  }
  return (
    <FadeIn key={String(on)} {...props}>
      {children}
    </FadeIn>
  );
}

/** `pop`: grows its child from `popFrom` each time `on` turns true. Turning off, the first draw and Reduce Motion are still. */
export function Pop({ on, children }: { on: boolean; children: ReactNode }) {
  const [scale] = useState(() => new Animated.Value(1));
  const was = useRef(on);
  useEffect(() => {
    const turnedOn = on && !was.current;
    was.current = on;
    if (!turnedOn) return;
    let live = true;
    void reduceMotionOn().then((reduce) => {
      if (!live || reduce) return;
      scale.setValue(motion.popFrom);
      Animated.spring(scale, { toValue: 1, ...springs.snappy, useNativeDriver: true }).start();
    });
    return () => {
      live = false;
    };
  }, [on, scale]);
  return <Animated.View style={{ transform: [{ scale }] }}>{children}</Animated.View>;
}
