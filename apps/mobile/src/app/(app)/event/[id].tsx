// Board: B6.1
import { useLocalSearchParams, useRouter } from "expo-router";
import { viewSource } from "@/model/viewSource";
import { EventScreen } from "@/screens/event/EventScreen";

export default function Event() {
  const router = useRouter();
  const { id, from } = useLocalSearchParams<{ id: string; from?: string }>();
  return (
    <EventScreen
      eventId={id}
      from={viewSource(from)}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onSeeEvents={() => router.replace("/")}
      onOpenHost={(hostId) => router.push({ pathname: "/host/[id]", params: { id: hostId, from: "event" } })}
    />
  );
}
