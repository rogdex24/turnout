import { useEffect } from "react";
import { AppState } from "react-native";
import { useDeps } from "./AppProviders";

/** Sends the waiting views and searches when the app leaves the screen: the phone may close it before their batch is due. */
export function useSendStats(): void {
  const { stats } = useDeps();
  useEffect(() => {
    const subscription = AppState.addEventListener("change", (state) => {
      if (state === "background") void stats.flush();
    });
    return () => subscription.remove();
  }, [stats]);
}
