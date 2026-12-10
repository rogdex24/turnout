// Guide screen: the review form, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useLocalSearchParams, useRouter } from "expo-router";
import { ReviewFormScreen } from "@/screens/review/ReviewFormScreen";

export default function Review() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ReviewFormScreen
      eventId={id}
      onBack={() => (router.canGoBack() ? router.back() : router.replace(`/event/${encodeURIComponent(id)}`))}
      onSeeEvents={() => router.replace("/")}
    />
  );
}
