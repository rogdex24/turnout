// Board: B14.1
import { useIsFocused, useRouter } from "expo-router";
import { useDeps } from "@/providers/AppProviders";
import { YouScreen } from "@/screens/you/YouScreen";
import type { YouTarget } from "@/screens/you/YouView";

const ROUTES = {
  profile: "/settings/profile",
  passport: "/passport",
  notifications: "/settings/notifications",
  privacy: "/settings/privacy",
  terms: "/settings/terms",
  grievance: "/settings/grievance",
  deleteAccount: "/settings/delete-account",
} as const satisfies Record<YouTarget, string>;

export default function You() {
  const router = useRouter();
  const { session } = useDeps();
  const front = useIsFocused();
  return (
    <YouScreen
      front={front}
      onOpen={(target) => router.push(ROUTES[target])}
      onSignOut={() => void session.signOut().catch(() => undefined)}
    />
  );
}
