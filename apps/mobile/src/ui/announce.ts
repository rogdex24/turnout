import { type ReactNode, useEffect, useRef } from "react";
import { AccessibilityInfo, Platform } from "react-native";

/** The words of a Text's children when they are plain text, else null. */
export function textOf(children: ReactNode): string | null {
  if (typeof children === "string" || typeof children === "number") return String(children);
  if (Array.isArray(children) && children.every((child) => typeof child === "string" || typeof child === "number")) {
    return children.join("");
  }
  return null;
}

/**
 * Says a message once when it appears or changes. Android reads `accessibilityLiveRegion`; iOS has no live regions, so VoiceOver is
 * told here. Queued, so it waits for the current sentence instead of cutting it off.
 */
export function useAnnounce(message: string | null) {
  const said = useRef<string | null>(null);
  useEffect(() => {
    if (Platform.OS !== "ios" || message === null || message === "" || said.current === message) return;
    said.current = message;
    AccessibilityInfo.announceForAccessibilityWithOptions(message, { queue: true });
  }, [message]);
}
