import { useSyncExternalStore } from "react";
import { Linking } from "react-native";
import { onRegistrationChange, pushRegistration } from "@/api/notifications";
import { usePushPermission } from "@/providers/usePushPermission";
import { NotificationsView } from "./NotificationsView";

/**
 * The phone's permission, and whether this phone's token reached the server, apart from it. While the
 * system has never asked, the page offers the question itself: iOS lists no notification switch for an app that has not asked, so
 * the phone's settings alone could not turn them on.
 */
export function NotificationsScreen({ onBack }: { onBack: () => void }) {
  const { permission, ask } = usePushPermission();
  const registration = useSyncExternalStore(onRegistrationChange, pushRegistration);
  return (
    <NotificationsView
      permission={permission?.status ?? null}
      registrationFailed={registration === "failed"}
      onBack={onBack}
      onOpenSettings={() => void Linking.openSettings()}
      onAsk={ask && (() => void ask())}
    />
  );
}
