import { useFocusEffect, useRouter } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
import { useState } from "react";
import type { ShowPageProps } from "@/screens/reels/ReelPage";
import { ReelsScreen } from "@/screens/reels/ReelsScreen";
import { ShowScreen } from "@/screens/show/ShowScreen";

/** The show's page beside a reel: the same screen as from the list, with its back button returning to the reel. */
function ReelShow({ publicId, onBack }: ShowPageProps) {
  const router = useRouter();
  return (
    <ShowScreen
      publicId={publicId}
      onBack={onBack}
      onSeeShows={() => router.navigate("/")}
      onGo={(id) => router.push({ pathname: "/show/[publicId]/go", params: { publicId: id } })}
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
  return <ReelsScreen ShowPage={ReelShow} playing={focused} />;
}
