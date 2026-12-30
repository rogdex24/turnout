import * as Haptics from "expo-haptics";
import { AccessibilityInfo } from "react-native";

/**
 * The haptic moments and the only file that imports expo-haptics (the `haptics-only-in-moments` dependency rule). Feedback is for the
 * moments the design allows (an event saved, a tap through to book, a review posted), a light tick for selection and a warning for
 * an error. Most taps get none. When Reduce Motion is on, nothing fires: the same preference that turns the animations off turns the buzz off.
 */
let reduceMotion = false;
let ready: Promise<void> | null = null;

function readReduceMotion(): Promise<void> {
  AccessibilityInfo.addEventListener("reduceMotionChanged", (on) => {
    reduceMotion = on;
  });
  return AccessibilityInfo.isReduceMotionEnabled().then(
    (on) => {
      reduceMotion = on;
    },
    () => undefined,
  );
}

/** The first call waits for the Reduce Motion setting to be read, so an early buzz cannot slip past it. */
function play(effect: () => Promise<void>): void {
  ready ??= readReduceMotion();
  ready
    .then(() => {
      if (!reduceMotion) return effect();
    })
    .catch(() => undefined);
}

export const moments = {
  /** A chip, tab or toggle changed. */
  selection: () => play(() => Haptics.selectionAsync()),
  saved: () => play(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light)),
  /** Tapped through to the organiser's booking page. */
  booked: () => play(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium)),
  /** The slide to come in reached the end, or the code was right: a new scene opens. */
  entered: () => play(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** Plays with the `celebrate` motion. */
  reviewPosted: () => play(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success)),
  /** A stamp hit the page of the passport. */
  stamped: () => play(() => Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy)),
  error: () => play(() => Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning)),
} as const;

/** For tests: forget what was read about Reduce Motion. */
export function resetMomentsForTest(): void {
  reduceMotion = false;
  ready = null;
}
