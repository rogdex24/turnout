// Board: B16.1

import { colors as palettes, typography } from "@turnout/design-tokens";
import { useSegments } from "expo-router";
import { NativeTabs } from "expo-router/native-tabs";
import { nav } from "@/copy/nav";
import { fade } from "@/ui/fx/light";
import { useColors } from "@/ui/theme";

/**
 * Four native tabs: Events, Saved, Reels, You. They are the system's own tab bar, so they take SF Symbols on iOS and Material symbols on
 * Android, not the Phosphor icons used inside screens.
 */
export default function TabsLayout() {
  const colors = useColors();
  // On Reels the bar is part of the dark stage in both themes: the stage color behind it, the dark scheme's tones on it (DESIGN.md, Reels).
  const onReels = useSegments().at(-1) === "reels";
  const bar = onReels ? palettes.dark : colors;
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
      rippleColor={fade(bar.ink, 0.12)}
      labelVisibilityMode="labeled"
    >
      <NativeTabs.Trigger name="index">
        <NativeTabs.Trigger.Icon sf={{ default: "ticket", selected: "ticket.fill" }} md="confirmation_number" />
        <NativeTabs.Trigger.Label>{nav.tabs.events}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="saved">
        <NativeTabs.Trigger.Icon sf={{ default: "bookmark", selected: "bookmark.fill" }} md="bookmark" />
        <NativeTabs.Trigger.Label>{nav.tabs.saved}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      {/* The stage stays dark behind iOS 26's glass bar, even before a reel draws. */}
      <NativeTabs.Trigger name="reels" contentStyle={{ backgroundColor: colors.marquee }}>
        <NativeTabs.Trigger.Icon sf={{ default: "play.rectangle", selected: "play.rectangle.fill" }} md="smart_display" />
        <NativeTabs.Trigger.Label>{nav.tabs.reels}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
      <NativeTabs.Trigger name="you">
        <NativeTabs.Trigger.Icon sf={{ default: "person.crop.circle", selected: "person.crop.circle.fill" }} md="account_circle" />
        <NativeTabs.Trigger.Label>{nav.tabs.you}</NativeTabs.Trigger.Label>
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
