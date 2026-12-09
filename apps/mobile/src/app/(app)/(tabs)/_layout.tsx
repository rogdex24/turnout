// Board: B16.1

import { useQuery } from "@tanstack/react-query";
import { colors as palettes, typography } from "@turnout/design-tokens";
import { useRouter, useSegments } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { groupsEnabled } from "@/api/features";
import { plansListQuery } from "@/api/plans";
import { nav } from "@/copy/nav";
import { badgeCount } from "@/model/plan";
import { useApi } from "@/providers/hooks";
import { useActivePlanBar } from "@/screens/home/activePlanBar";
import { PlanAccessory } from "@/screens/home/PlanAccessory";
import { glassBuilt } from "@/ui/glass";
import { useColors } from "@/ui/theme";

/**
 * Four native tabs: Shows, Reels, Plans, You. They are the system's own tab bar, so they take SF Symbols on iOS and Material symbols on
 * Android, not the Phosphor icons used inside screens. The Plans tab carries a count of the plans that are waiting on the person.
 * On iOS 26 the active plan sits in the tab bar's accessory, glass like the bar; elsewhere Home docks it (DESIGN.md, Liquid Glass).
 */
export default function TabsLayout() {
  const colors = useColors();
  // On Reels the bar is part of the dark stage in both themes: the stage color behind it, the dark scheme's tones on it (DESIGN.md, Reels).
  const onReels = useSegments().at(-1) === "reels";
  const bar = onReels ? palettes.dark : colors;
  const api = useApi();
  const router = useRouter();
  const waiting = badgeCount(useQuery({ ...plansListQuery(api), enabled: groupsEnabled() }).data?.plans ?? []);
  const plan = useActivePlanBar((planId) => router.push({ pathname: "/plans/[planId]", params: { planId } }));
  return (
    <NativeTabs
      backgroundColor={onReels ? colors.marquee : colors.surface}
      tintColor={bar.ink}
      iconColor={{ default: bar.muted, selected: bar.ink }}
      labelStyle={{
        default: { color: bar.muted, fontSize: typography.label.fontSize },
        selected: { color: bar.ink, fontSize: typography.label.fontSize },
      }}
      indicatorColor={bar.surfaceRaised}
      // Android labels only the selected tab once there are four; every tab keeps its name.
      labelVisibilityMode="labeled"
    >
      {glassBuilt() && plan ? (
        <NativeTabs.BottomAccessory>
          <PlanAccessory {...plan} />
        </NativeTabs.BottomAccessory>
      ) : null}
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf={{ default: "ticket", selected: "ticket.fill" }} md="confirmation_number" />
        <NativeTabs.Trigger.Label>{nav.tabs.shows}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* The stage stays dark behind iOS 26's glass bar, even before a reel draws. */}
      <NativeTabs.Trigger name="reels" contentStyle={{ backgroundColor: colors.marquee }}>
        <NativeTabs.Trigger.Icon sf={{ default: "play.rectangle", selected: "play.rectangle.fill" }} md="smart_display" />
        <NativeTabs.Trigger.Label>{nav.tabs.reels}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="plans">
        <NativeTabs.Trigger.Icon sf={{ default: "calendar.badge.checkmark", selected: "calendar.badge.checkmark" }} md="event_available" />
        <NativeTabs.Trigger.Label>{nav.tabs.plans}</NativeTabs.Trigger.Label>
        {/* expo-router shows any child as the badge text and ignores hidden then, so a zero count renders no badge at all. */}
        {waiting > 0 ? <NativeTabs.Trigger.Badge>{String(waiting)}</NativeTabs.Trigger.Badge> : null}
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="you">
        <NativeTabs.Trigger.Icon sf={{ default: "person.crop.circle", selected: "person.crop.circle.fill" }} md="account_circle" />
        <NativeTabs.Trigger.Label>{nav.tabs.you}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
