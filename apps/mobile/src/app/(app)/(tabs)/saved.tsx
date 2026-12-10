// Guide screen: the Saved tab, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useRouter } from "expo-router";
import { SavedScreen } from "@/screens/saved/SavedScreen";

export default function Saved() {
  const router = useRouter();
  return (
    <SavedScreen
      onOpenEvent={(eventId) => router.push(`/event/${encodeURIComponent(eventId)}`)}
      onOpenHost={(hostId) => router.push(`/host/${encodeURIComponent(hostId)}`)}
      onFindEvents={() => router.navigate("/")}
    />
  );
}
