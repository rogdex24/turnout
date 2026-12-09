// Board: B16.1
import { Stack } from "expo-router";
import { nativePush } from "@/api/pushNative";
import { useOpenHeldLink } from "@/providers/useHeldLink";
import { useNotificationRouting } from "@/providers/useNotificationRouting";
import { useReturnToPick } from "@/providers/useReturnToPick";
import { useColors } from "@/ui/theme";

// A screen in the app that throws keeps the providers above it, so Go to Home works from here.
export { RouteError as ErrorBoundary } from "@/screens/boot/RouteError";

/**
 * Every pushed screen is a Stack screen, so the system back pops it. Each screen draws its own
 * back button. This layout is also where a tapped notification is routed, the push token is given to the server, a show link
 * opened during onboarding is opened and a picker Android interrupted is returned to.
 */
export default function AppLayout() {
  const colors = useColors();
  useNotificationRouting(nativePush);
  useOpenHeldLink();
  useReturnToPick();
  return <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.bg } }} />;
}
