// Board: B6.1
import { useLocalSearchParams, useRouter } from "expo-router";
import { EventScreen } from "@/screens/event/EventScreen";
import { useEdgeBack } from "@/screens/event/ZoomLink";

export default function Event() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  useEdgeBack();
  return (
    <EventScreen
      eventId={id}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onSeeEvents={() => router.replace("/")}
      onOpenHost={(hostId) => router.push({ pathname: "/host/[id]", params: { id: hostId } })}
    />
  );
}
