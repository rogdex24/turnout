// Guide screen: a host's page, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useLocalSearchParams, useRouter } from "expo-router";
import { viewSource } from "@/model/viewSource";
import { HostScreen } from "@/screens/host/HostScreen";

export default function Host() {
  const router = useRouter();
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  return (
    <HostScreen
      hostId={id}
      from={viewSource(from)}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onOpenEvent={(eventId) => router.push({ pathname: "/event/[id]", params: { id: eventId, from: "host" } })}
      onSeeEvents={() => router.replace("/")}
    />
  );
}
