import { useFocusEffect, useRouter } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useState } from "react";
import { EventScreen } from "@/screens/event/EventScreen";
import type { EventPageProps } from "@/screens/reels/ReelPage";
import { ReelsScreen } from "@/screens/reels/ReelsScreen";

/** The event's page beside a reel: the same screen as from the list, with its back button returning to the reel. */
function ReelEvent({ eventId, open, onBack }: EventPageProps) {
  const router = useRouter();
  return (
    <EventScreen
      eventId={eventId}
      from="reel"
      open={open}
      onBack={onBack}
      onSeeEvents={() => router.navigate("/")}
      onOpenHost={(hostId) => router.push({ pathname: "/host/[id]", params: { id: hostId, from: "event" } })}
    />
  );
}

/** No board step: the Reels tab is an exploration that came after the design board (DESIGN.md, Reels). */
export default function Reels() {
  // Native tabs keep this tab mounted in the background, so the reel plays only while the tab is in front. The feed turns the
  // status bar light while reels are on their dark stage; leaving the tab hands it back to the theme.
  const [focused, setFocused] = useState(false);
  useFocusEffect(() => {
    setFocused(true);
    return () => {
      setFocused(false);
      setStatusBarStyle("auto");
    };
  });
  return <ReelsScreen EventPage={ReelEvent} playing={focused} />;
}
