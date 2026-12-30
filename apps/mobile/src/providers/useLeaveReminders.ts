import { useIsRestoring } from "@tanstack/react-query";
import { useEffect } from "react";
import { AppState } from "react-native";
import { keyStartsWith, queryKeys } from "../api/keys";
import { checkLeaveEvents, leaveTimesText, onLeaveTimes, type ReminderNative, syncLeaveReminders } from "../api/leaveTimes";
import { onPermissionChanged } from "../api/notifications";
import { isApiError } from "../model/apiError";
import { useDeps } from "./AppProviders";
import { useSessionState } from "./hooks";

let queue: Promise<void> = Promise.resolve();

/**
 * Keeps the reminders to leave right for as long as the app runs: at start, on each return, when a time is set or taken back, and
 * whenever the phone hears something new of an event or of the person's plan for it. One pass at a time.
 */
export function useLeaveReminders(native: ReminderNative): void {
  const { api, prefs, queryClient } = useDeps();
  const signedIn = useSessionState().status === "signed_in";
  const restoring = useIsRestoring();
  const ready = signedIn && !restoring;
  useEffect(() => {
    const parts = { api, prefs, queryClient };
    let timer: ReturnType<typeof setTimeout> | undefined;
    let ask = false;
    /** Many changes at once are one pass. By then a page's own read is under way and is joined, not sent twice. */
    const soon = (check: boolean) => {
      ask ||= check && ready;
      timer ??= setTimeout(() => {
        timer = undefined;
        if (ask) checkLeaveEvents(parts);
        ask = false;
        queue = queue.then(() => syncLeaveReminders(parts, native, Date.now())).catch(() => undefined);
      }, 0);
    };
    const any = () => leaveTimesText(prefs) !== undefined;
    soon(true);
    const stops = [
      onLeaveTimes(() => soon(false)),
      onPermissionChanged(() => soon(false)),
      queryClient.getMutationCache().subscribe(({ type }) => type === "updated" && any() && soon(false)),
      queryClient.getQueryCache().subscribe((event) => {
        if (event.type !== "updated" || !any()) return;
        const { action, query } = event;
        const page = keyStartsWith(query.queryKey, queryKeys.eventDetails());
        // A notice says there is news by marking these old.
        if (action.type === "invalidate" && (page || keyStartsWith(query.queryKey, queryKeys.saves()))) soon(true);
        // Any other failure teaches nothing, and asking again after it would never end.
        else if (
          action.type === "success" ||
          (action.type === "error" && page && isApiError(action.error) && action.error.kind === "not_found")
        )
          soon(false);
      }),
    ];
    const subscription = AppState.addEventListener("change", (state) => state === "active" && soon(true));
    return () => {
      clearTimeout(timer);
      subscription.remove();
      for (const stop of stops) stop();
    };
  }, [api, prefs, queryClient, native, ready]);
}
