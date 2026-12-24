// Guide screen: "I'm coming" to an event with no booking page, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useLocalSearchParams, useRouter } from "expo-router";
import { RsvpFormScreen } from "@/screens/rsvp/RsvpFormScreen";

export default function Coming() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <RsvpFormScreen
      eventId={id}
      onBack={() => (router.canGoBack() ? router.back() : router.replace(`/event/${encodeURIComponent(id)}`))}
      onSeeEvents={() => router.replace("/")}
    />
  );
}
