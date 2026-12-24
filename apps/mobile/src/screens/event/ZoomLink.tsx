import type { AppViewSource } from "@turnout/contract/app/stats";
import { Link, usePreventZoomTransitionDismissal } from "expo-router";
import { type ReactElement, useEffect, useState } from "react";
import { Platform } from "react-native";
import { eventDetailQuery } from "@/api/events";
import { useDeps } from "@/providers/AppProviders";

/** iOS 18 and later can grow a view into the page it opens. Elsewhere the page fades in and rises (`(app)/_layout.tsx`). */
export const ZOOMS = Platform.OS === "ios" && Number.parseInt(Platform.Version, 10) >= 18;

export interface ZoomLinkProps {
  eventId: string;
  /** Where the card stands, for the counts: a link opens the page itself, without `onPress`. */
  from: AppViewSource;
  /** Told as the card is pressed, whichever way the page then opens. */
  onOpened?: () => void;
  onPress: () => void;
  /** The card. It calls `onTouch` as the finger comes down. */
  children: (onPress: () => void, onTouch?: () => void) => ReactElement;
}

/**
 * Opens an event from its card. Where the phone can zoom, the link opens the page itself, because only a link can say which view it
 * grows from; elsewhere the card's own `onPress` does. `onOpened` runs both ways. The card marks its poster with `ZoomFrom`.
 */
export function ZoomLink(props: ZoomLinkProps) {
  if (ZOOMS) return <Zooming {...props} />;
  return props.children(() => {
    props.onOpened?.();
    props.onPress();
  });
}

const nothing = () => undefined;

function Zooming({ eventId, from, onOpened = nothing, children }: ZoomLinkProps) {
  const { api, queryClient } = useDeps();
  return (
    <Link href={{ pathname: "/event/[id]", params: { id: eventId, from } }} asChild>
      {/* The page is read from the first touch, so the ticket is there when the poster lands. */}
      {children(onOpened, () => void queryClient.prefetchQuery(eventDetailQuery(api, eventId)))}
    </Link>
  );
}

/** The poster the page grows out of, and goes back into. One view. */
export function ZoomFrom({ children }: { children: ReactElement }) {
  return ZOOMS ? <Link.AppleZoom>{children}</Link.AppleZoom> : children;
}

/** Where the poster lands on the page. One view. */
export function ZoomInto({ children }: { children: ReactElement }) {
  return ZOOMS ? <Link.AppleZoomTarget>{children}</Link.AppleZoomTarget> : children;
}

/** How far from the left edge a swipe back may start. */
const EDGE = 40;

/**
 * Keeps the way back on a page that zoomed in to a swipe from the left edge, as on every page. By default a pull down closes it too, and
 * that pull belongs to the poster, which grows with it.
 */
export function useEdgeBack(): void {
  // The router's hook skips its first run, before the page knows it zoomed in, and runs again only when the box changes.
  const [mounted, setMounted] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setMounted(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  usePreventZoomTransitionDismissal(mounted ? { unstable_dismissalBoundsRect: { maxX: EDGE } } : undefined);
}
