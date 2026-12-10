// Guide screen: a host's page, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useLocalSearchParams, useRouter } from "expo-router";
import { HostScreen } from "@/screens/host/HostScreen";

export default function Host() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <HostScreen
      hostId={id}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onOpenEvent={(eventId) => router.push(`/event/${encodeURIComponent(eventId)}`)}
      onSeeEvents={() => router.replace("/")}
    />
  );
}
