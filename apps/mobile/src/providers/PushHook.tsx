import { Redirect, useLocalSearchParams } from "expo-router";
import { resolveTapRoute } from "@/api/notifications";

/** Routes a push made of the link's three fields the way a tap on a real one is routed, then replaces itself with that screen. */
export function PushHook() {
  const { kind, noticeId, planId } = useLocalSearchParams<{ kind?: string; noticeId?: string; planId?: string }>();
  const route = resolveTapRoute({ kind, noticeId, planId: planId ?? null });
  return <Redirect href={route as Parameters<typeof Redirect>[0]["href"]} />;
}
