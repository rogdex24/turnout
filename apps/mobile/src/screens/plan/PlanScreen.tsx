import { useQuery } from "@tanstack/react-query";
import { CalendarX } from "phosphor-react-native";
import { useEffect, useSyncExternalStore } from "react";
import { groupQuery } from "@/api/groups";
import { memberShowQuery, planDetailQuery } from "@/api/plans";
import { confirmedPlayed, markConfirmedPlayed } from "@/api/prefs";
import { plan as copy } from "@/copy/plan";
import { isApiError } from "@/model/apiError";
import { groupFacts } from "@/model/groupFacts";
import { PLAN_POLL_MS, planPollMs } from "@/model/plan";
import { useDeps } from "@/providers/AppProviders";
import { useApi } from "@/providers/hooks";
import { useNow } from "@/providers/useNow";
import { BackBar } from "@/ui/BackBar";
import { EmptyState } from "@/ui/EmptyState";
import { ErrorState } from "@/ui/ErrorState";
import { moments } from "@/ui/moments";
import { SafeAreaView } from "@/ui/primitives/SafeAreaView";
import { SkeletonRow } from "@/ui/SkeletonRow";
import { PlanView } from "./PlanView";

export interface PlanScreenProps {
  planId: string;
  /** False while another screen (the meet card, the chat) covers this one, which stops the polling. */
  focused: boolean;
  onBack: () => void;
  onAddTicket: () => void;
  /** Opens the meet card of this group (A15's page). */
  onOpenMeetCard: (groupId: string) => void;
  /** Opens the after-the-show screen of this group (A20). */
  onOpenAfter: (groupId: string) => void;
  onLeave: () => void;
  onFindShow: () => void;
  onChangeHandle: () => void;
  /** The plan is not there: back to the list. */
  onPlans: () => void;
}

/**
 * One plan on live data. The plan is read again every minute while the screen is on top and the plan has not ended, so a ticket the
 * operator has looked at or a group that has formed shows up without a pull. The group is asked for only while it is confirmed or live, and only its size and times are kept (`groupFacts`).
 */
export function PlanScreen({
  planId,
  focused,
  onBack,
  onAddTicket,
  onOpenMeetCard,
  onOpenAfter,
  onLeave,
  onFindShow,
  onChangeHandle,
  onPlans,
}: PlanScreenProps) {
  const api = useApi();
  const { prefs, connectivity, queryClient } = useDeps();
  const offline = useSyncExternalStore(connectivity.subscribe, connectivity.isOffline);
  const now = useNow(PLAN_POLL_MS);
  const plan = useQuery({
    ...planDetailQuery(api, planId, queryClient),
    refetchInterval: (query) => planPollMs(query.state.data?.state, focused),
  });
  const data = plan.data;
  const wantsGroup = data?.group != null && (data.state === "group_confirmed" || data.state === "meet_card_live");
  // Polled with the plan, so a group that shrinks after the lock shows its new size and the smaller-than-usual note.
  const group = useQuery({
    ...groupQuery(api, data?.group?.id ?? ""),
    enabled: wantsGroup,
    refetchInterval: focused ? PLAN_POLL_MS : false,
  });
  const looking = useQuery({ ...memberShowQuery(api, data?.eventId ?? ""), enabled: data?.state === "finding_group" });

  const confirmed = data?.state === "group_confirmed";
  useEffect(() => {
    if (!confirmed || confirmedPlayed(prefs, planId)) return;
    markConfirmedPlayed(prefs, planId);
    moments.groupConfirmed();
  }, [confirmed, prefs, planId]);

  if (!data) {
    const missing = plan.isError && isApiError(plan.error) && plan.error.kind === "not_found";
    // Offline with nothing kept: the query waits for the network without failing, so say so instead of loading forever.
    const stalledOffline = plan.fetchStatus === "paused";
    return (
      <SafeAreaView className="flex-1 bg-bg" testID="plan-loading">
        <BackBar onBack={onBack} />
        {missing ? (
          <EmptyState
            icon={CalendarX}
            title={copy.missing.title}
            body={copy.missing.body}
            action={{ title: copy.missing.action, onPress: onPlans }}
          />
        ) : plan.isError || stalledOffline ? (
          <ErrorState
            kind={stalledOffline || (isApiError(plan.error) && plan.error.kind === "offline") ? "offline" : "other"}
            onRetry={() => void plan.refetch()}
          />
        ) : (
          <SkeletonRow />
        )}
      </SafeAreaView>
    );
  }

  return (
    <PlanView
      plan={data}
      facts={groupFacts(data, group.data)}
      now={now}
      lookingCount={looking.data?.lookingCount ?? null}
      offline={offline}
      onBack={onBack}
      onAddTicket={onAddTicket}
      onOpenMeetCard={() => data.group && onOpenMeetCard(data.group.id)}
      onOpenAfter={() => data.group && onOpenAfter(data.group.id)}
      onLeave={onLeave}
      onFindShow={onFindShow}
      onChangeHandle={onChangeHandle}
    />
  );
}
