// Guide screen: the review form, after the board (GUIDE_SCREENS in boardTrace.test.ts).
import { useLocalSearchParams, useRouter } from "expo-router";
import { ReviewFormScreen } from "@/screens/review/ReviewFormScreen";

/** With nothing to go back to, a notice opened this form: the review request is the only way in from outside. */
export default function Review() {
  const router = useRouter();
  const { id } = useLocalSearchParams<{ id: string }>();
  return (
    <ReviewFormScreen
      eventId={id}
      onBack={() => (router.canGoBack() ? router.back() : router.replace({ pathname: "/event/[id]", params: { id, from: "notice" } }))}
      onSeeEvents={() => router.replace("/")}
    />
  );
}
