import { Redirect, useLocalSearchParams } from "expo-router";
import { resolveTapRoute } from "@/api/notifications";

/** Routes a push made of the link's fields the way a tap on a real one is routed, then replaces itself with that screen. */
export function PushHook() {
  const { kind, noticeId, planId, eventId } = useLocalSearchParams<{
    kind?: string;
    noticeId?: string;
    planId?: string;
    eventId?: string;
  }>();
  const route = resolveTapRoute({ kind, noticeId, planId: planId ?? null, eventId: eventId ?? null });
  return <Redirect href={route as Parameters<typeof Redirect>[0]["href"]} />;
}
