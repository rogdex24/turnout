import { useEffect, useState } from "react";
import { AppState } from "react-native";
import { telemetry } from "@/analytics";
import { type PushPermission, permissionChanged } from "@/api/notifications";
import { nativePush } from "@/api/pushNative";
import { useDeps } from "./AppProviders";

/**
 * Whether this phone lets us notify, read again each time the person comes back from the phone's settings. `ask` shows the system's
 * question and is there only while it was never asked.
 */
export function usePushPermission(): { permission: PushPermission | null; ask: (() => Promise<void>) | undefined } {
  const { prefs } = useDeps();
  const [permission, setPermission] = useState<PushPermission | null>(null);

  useEffect(() => {
    let live = true;
    const read = () => {
      nativePush
        .permission()
        .then((result) => live && setPermission(result))
        .catch(() => undefined);
    };
    read();
    const subscription = AppState.addEventListener("change", (state) => state === "active" && read());
    return () => {
      live = false;
      subscription.remove();
    };
  }, []);

  const ask = async () => {
    try {
      const answer = await nativePush.requestPermission();
      setPermission(answer);
      telemetry(prefs).track("push_answered", { allowed: answer.status === "granted" });
      // The app layout registers this phone with the server again, so a fresh grant reaches it.
      permissionChanged();
    } catch {
      // A failed question leaves the page as it was; the phone's settings are still there.
    }
  };
  return { permission, ask: permission?.status === "undetermined" && permission.canAskAgain ? ask : undefined };
}
