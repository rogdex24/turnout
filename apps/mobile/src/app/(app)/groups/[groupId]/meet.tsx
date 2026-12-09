// Board: B11.1
import { useIsFocused, useLocalSearchParams, useRouter } from "expo-router";
import { MeetScreen } from "@/screens/meet/MeetScreen";
import { useBlockCapture } from "@/ui/useBlockCapture";

export default function Meet() {
  // The meet card shows the group's names, faces and the cafe.
  useBlockCapture();
  const router = useRouter();
  const isFocused = useIsFocused();
  const { groupId } = useLocalSearchParams<{ groupId: string }>();
  return (
    <MeetScreen
      groupId={groupId}
      focused={isFocused}
      onBack={() => (router.canGoBack() ? router.back() : router.replace("/"))}
      onOpenShow={(eventId) => router.push({ pathname: "/show/[publicId]", params: { publicId: eventId } })}
      onLeave={(planId) => router.push({ pathname: "/plans/[planId]/cancel", params: { planId } })}
      onOpenThread={() => router.push({ pathname: "/groups/[groupId]/thread", params: { groupId } })}
      onReport={() => router.push({ pathname: "/report", params: { groupId } })}
      onClosed={() => router.replace("/plans")}
      onOpenAfter={() => router.push(`/groups/${groupId}/after`)}
    />
  );
}
