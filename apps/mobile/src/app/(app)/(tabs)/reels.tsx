import { useFocusEffect, useRouter } from "expo-router";
import { setStatusBarStyle } from "expo-status-bar";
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
  // The reels sit on a dark stage in both themes, so the status bar is light while the tab is open.
  useFocusEffect(() => {
    setStatusBarStyle("light");
    return () => setStatusBarStyle("auto");
  });
  return <ReelsScreen ShowPage={ReelShow} />;
}
