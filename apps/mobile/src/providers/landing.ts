import { usePathname } from "expo-router";
import { useEffect, useSyncExternalStore } from "react";
import { releaseSplash } from "./splash";

/** The longest the splash waits for the page a tapped notification opens. */
export const LANDING_MS = 1000;

let landing = false;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

function set(next: boolean): void {
  landing = next;
  for (const listener of listeners) listener();
}

/** A tap on a notification started the app and its page is on the way, so the splash stays over Home until the page is there. */
export const isLanding = (): boolean => landing;

/** Called before the tapped page is opened. It always ends by itself, and lets the splash go with it. */
export function startLanding(): void {
  set(true);
  setTimeout(() => {
    set(false);
    releaseSplash();
  }, LANDING_MS);
}

/** `(app)` lets the splash go once the page is over Home. True means that page takes its place without the slide, which would show Home. */
export function useLanding(): boolean {
  const on = useSyncExternalStore(subscribe, isLanding);
  const arrived = usePathname() !== "/";
  useEffect(() => {
    if (!on || !arrived) return;
    // A frame later, so the phone has put the page up.
    const frame = requestAnimationFrame(releaseSplash);
    return () => cancelAnimationFrame(frame);
  }, [on, arrived]);
  return on;
}
