import { motion, springs } from "@turnout/design-tokens";
import { type ReactNode, useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, type StyleProp, type ViewStyle } from "react-native";

/**
 * The app's motion vocabulary (DESIGN.md, Mobile app, Motion): `enter`, `reveal` and `celebrate` live here, `press` is the pressed
 * feedback in `primitives/press.ts`. A screen uses these and never its own spring or duration. Each waits for the Reduce Motion
 * setting before it moves, so nothing slips past it, and animates only opacity and transform on the native driver.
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
