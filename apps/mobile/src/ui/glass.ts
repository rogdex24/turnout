import { isGlassEffectAPIAvailable, isLiquidGlassAvailable } from "expo-glass-effect";
import { useEffect, useState } from "react";
import { AccessibilityInfo } from "react-native";

let built: boolean | undefined;

/**
 * Whether this build and OS can draw Liquid Glass: iOS 26 or later, with the API present (some iOS 26 betas lack it and crash).
 * Neither can change while the app runs, so it is read once. A missing native module (Android, Jest) reads as no glass.
 */
export function glassBuilt(): boolean {
  if (built === undefined) {
    try {
      built = isLiquidGlassAvailable() && isGlassEffectAPIAvailable();
    } catch {
      built = false;
    }
  }
  return built;
}

/** True while the system Reduce Transparency setting is on (iOS). */
export function useReduceTransparency(): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    let live = true;
    AccessibilityInfo.isReduceTransparencyEnabled().then(
      (value) => live && setOn(value),
      () => undefined,
    );
    const sub = AccessibilityInfo.addEventListener("reduceTransparencyChanged", setOn);
    return () => {
      live = false;
      sub.remove();
    };
  }, []);
  return on;
}

/** Draw glass here: the build supports it and Reduce Transparency is off. Otherwise the caller keeps its solid look (DESIGN.md). */
export function useGlass(): boolean {
  const reduceTransparency = useReduceTransparency();
  return glassBuilt() && !reduceTransparency;
}
