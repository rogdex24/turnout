// Board: B6.1
import { useLocalSearchParams, useRouter } from "expo-router";
import { viewSource } from "@/model/viewSource";
import { EventScreen } from "@/screens/event/EventScreen";
import { useEdgeBack } from "@/screens/event/ZoomLink";

export default function Event() {
  const router = useRouter();
  const { id, from, changed } = useLocalSearchParams<{ id: string; from?: string; changed?: string }>();
  useEdgeBack();
  return (
    <EventScreen
      eventId={id}
      from={viewSource(from)}
      changed={changed === "1"}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onSeeEvents={() => router.replace("/")}
      onOpenHost={(hostId) => router.push({ pathname: "/host/[id]", params: { id: hostId, from: "event" } })}
    />
  );
}
