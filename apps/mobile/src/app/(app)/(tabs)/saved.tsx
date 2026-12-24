// Guide screen: the Saved tab, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useRouter } from "expo-router";
import { SavedScreen } from "@/screens/saved/SavedScreen";

export default function Saved() {
  const router = useRouter();
  return (
    <SavedScreen
      onOpenEvent={(eventId) => router.push({ pathname: "/event/[id]", params: { id: eventId, from: "saved" } })}
      onOpenHost={(hostId) => router.push({ pathname: "/host/[id]", params: { id: hostId, from: "saved" } })}
      onFindEvents={() => router.navigate("/")}
    />
  );
}
