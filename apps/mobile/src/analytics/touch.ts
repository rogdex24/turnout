/** Where a finger was, in points from the corner of the screen. */
export interface TouchPoint {
  pageX: number;
  pageY: number;
}

/** A finger that ends further away than this was scrolling or swiping. React Native gives up a long press at the same distance. */
const TAP_SLOP = 10;

export const isTap = (from: TouchPoint | null, to: TouchPoint): boolean =>
  from !== null && Math.hypot(to.pageX - from.pageX, to.pageY - from.pageY) <= TAP_SLOP;

/** The part of a React fiber this file reads. */
interface Fiber {
  memoizedProps?: { testID?: unknown } | null;
  return?: Fiber | null;
}

/** An icon's own test id, which phosphor gives every icon. The button around it is what was tapped. */
const ICON = /^phosphor-react-native-/;

/**
 * The nearest test id at or above what was touched, or null. An id or a number at its end is cut, so `event-card-01abc` counts as
 * `event-card`: a real id is a ULID, which always starts with a digit.
 */
export function touchedTestId(event: unknown): string | null {
  // React Native keeps the fiber on the touched element (`ReactNativeElement`).
  const { target } = event as { target?: { __internalInstanceHandle?: Fiber } | null };
  for (let fiber = target?.__internalInstanceHandle; fiber; fiber = fiber.return ?? undefined) {
    const testID = fiber.memoizedProps?.testID;
    if (typeof testID === "string" && testID !== "" && !ICON.test(testID)) return testID.replace(/-\d.*$/, "");
  }
  return null;
}
