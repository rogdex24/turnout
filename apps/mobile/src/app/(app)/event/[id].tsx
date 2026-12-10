// Board: B6.1
import { useLocalSearchParams, useRouter } from "expo-router";
import { EventScreen } from "@/screens/event/EventScreen";

export default function Event() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <EventScreen
      eventId={id}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onSeeEvents={() => router.replace("/")}
      onOpenHost={(hostId) => router.push({ pathname: "/host/[id]", params: { id: hostId } })}
    />
  );
}
