// Board: B16.1
import { Stack } from "expo-router";
import { nativeLocation } from "@/api/locationNative";
import { nativePush } from "@/api/pushNative";
import { useLanding } from "@/providers/landing";
import { useLocationSharing } from "@/providers/location";
import { useOpenHeldLink } from "@/providers/useHeldLink";
import { useNotificationRouting } from "@/providers/useNotificationRouting";
import { useSendStats } from "@/providers/useSendStats";
import { ZOOMS } from "@/screens/event/ZoomLink";
import { useColors } from "@/ui/theme";

// A screen in the app that throws keeps the providers above it, so Go to Home works from here.
export { RouteError as ErrorBoundary } from "@/screens/boot/RouteError";

/**
 * Every pushed screen is a Stack screen, so the system back pops it. Each screen draws its own
 * back button. This layout is also where a tapped notification is routed, the push token is given to the server, the server is told
 * where the phone is when the person allows it and what was looked at when the app leaves the screen, and an event link opened during
 * onboarding is opened.
 */
export default function AppLayout() {
  const colors = useColors();
  useNotificationRouting(nativePush);
  useLocationSharing(nativeLocation);
  useSendStats();
  useOpenHeldLink();
  const animation = useLanding() ? "none" : undefined;
  return (
    <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg }, animation }}>
      {/* The event page grows out of its card where the phone can do that. Elsewhere it fades in and rises, not the system's slide. */}
      <Stack.Screen name="event/[id]" options={{ animation: animation ?? (ZOOMS ? undefined : "fade_from_bottom") }} />
      <Stack.Screen name="places/[slug]" options={{ animation: animation ?? "fade_from_bottom" }} />
    </Stack>
  );
}
