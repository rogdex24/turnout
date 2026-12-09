import { useQuery } from "@tanstack/react-query";
import { groupsEnabled } from "@/api/features";
import { plansListQuery } from "@/api/plans";
import { activePlan } from "@/model/plan";
import { planStatus } from "@/model/planStatus";
import { istShort } from "@/model/planTime";
import { useApi } from "@/providers/hooks";
import { statusText } from "@/screens/plans/statusLine";
import type { PlanBarProps } from "./PlanBar";

/**
 * The active plan bar from GET /plans: left out while the plans are not in, and when there is no plan that can move. Home docks it
 * on Android and older iOS; on iOS 26 the tabs layout shows it in the tab bar's accessory.
 */
export function useActivePlanBar(onOpenPlan: (planId: string) => void): PlanBarProps | null {
  const api = useApi();
  const plans = useQuery({ ...plansListQuery(api), enabled: groupsEnabled() });
  const active = plans.data ? activePlan(plans.data.plans) : null;
  if (!active) return null;
  const status = planStatus(active);
  return {
    title: active.show.title,
    // A plan carries no category, so the bar uses the plain tone.
    category: "other",
    when: istShort(active.show.startsAt),
    status: statusText(status),
    live: status.tone === "live",
    onPress: () => onOpenPlan(active.id),
  };
}
