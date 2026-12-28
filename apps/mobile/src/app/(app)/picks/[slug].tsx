// Guide screen: an edition of picks, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useLocalSearchParams, useRouter } from "expo-router";
import { PicksScreen } from "@/screens/picks/PicksScreen";

export default function Picks() {
  const router = useRouter();
  const { slug } = useLocalSearchParams<{ slug: string }>();
  return (
    <PicksScreen
      slug={slug}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onOpenEvent={(eventId) => router.push({ pathname: "/event/[id]", params: { id: eventId, from: "picks" } })}
      onSeeEvents={() => router.replace("/")}
    />
  );
}
