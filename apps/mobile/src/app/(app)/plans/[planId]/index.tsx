// Board: B9.1
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { PlanScreen } from "@/screens/plan/PlanScreen";

export default function PlanDetail() {
  const router = useRouter();
  // The meet card, the chat and the ticket screen open over the plan; it stops polling while they cover it.
  const isFocused = useIsFocused();
  const { planId } = useLocalSearchParams<{ planId: string }>();
  const leave = () => (router.canGoBack() ? router.back() : router.replace("/plans"));
  return (
    <PlanScreen
      planId={planId}
      focused={isFocused}
      onBack={leave}
      onAddTicket={() => router.push({ pathname: "/plans/[planId]/ticket", params: { planId } })}
      onOpenMeetCard={(groupId) => router.push(`/groups/${groupId}/meet`)}
      onOpenAfter={(groupId) => router.push(`/groups/${groupId}/after`)}
      onLeave={() => router.push({ pathname: "/plans/[planId]/cancel", params: { planId } })}
      onFindShow={() => router.navigate("/")}
      onChangeHandle={() => router.push("/settings/social")}
      onPlans={() => router.replace("/plans")}
    />
  );
}
