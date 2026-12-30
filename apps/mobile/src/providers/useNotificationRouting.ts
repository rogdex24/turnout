import { useQuery } from "@tanstack/react-query";
import type { PushPayload } from "@turnout/contract/app/notices";
import { useRouter } from "expo-router";
import { useEffect, useReducer } from "react";
import { AppState } from "react-native";
import { telemetry } from "@/analytics";
import { closeInApp } from "@/api/browser";
import { configQuery } from "@/api/config";
import { type QueryKey, queryKeys } from "@/api/keys";
import { FOREGROUND, onPermissionChanged, type PushNative, pushRegistration, registerDevice, resolveTapRoute } from "@/api/notifications";
import { LEAVE_NOTICE, parsePushData } from "@/model/notificationRoute";
import { useDeps } from "./AppProviders";
import { useSessionState } from "./hooks";
import { startLanding } from "./landing";

/**
 * Everything the phone's notifications need once a person is in the app: the Android channels, how a push is shown while the app
 * is open, where a tap goes, and giving the server this phone's token. This never asks the system's permission question: the
 * notifications settings page asks, and says so through `permissionChanged`, which runs the registration again.
 */
export function useNotificationRouting(native: PushNative): void {
  const { api, prefs, connectivity, queryClient } = useDeps();
  const router = useRouter();
  const { status, userId } = useSessionState();
  const signedIn = status === "signed_in";
  const config = useQuery({ ...configQuery(api), enabled: signedIn });
  const push = config.data?.push;
  const [asked, noteAsked] = useReducer((n: number) => n + 1, 0);
  useEffect(() => onPermissionChanged(noteAsked), []);
  useEffect(() => native.onTokenChange(noteAsked), [native]);
  // A grant made in the phone's settings, or a token or request that failed, is picked up when the app comes back to the front or
  // the server answers again. Once the server has the token, nothing more runs until something changes.
  useEffect(() => {
    const retry = () => {
      if (pushRegistration() !== "done") noteAsked();
    };
    const subscription = AppState.addEventListener("change", (state) => state === "active" && retry());
    const stop = connectivity.subscribe(() => !connectivity.isOffline() && retry());
    return () => {
      subscription.remove();
      stop();
    };
  }, [connectivity]);

  useEffect(() => {
    void native.setUpChannels().catch(() => undefined);
    /** Reads again what the push is about: this phone may hold it without the news, on the page that is open or the one a tap opens. */
    const refresh = (push: PushPayload | null) => {
      const read = (queryKey: QueryKey) => void queryClient.invalidateQueries({ queryKey });
      if (push?.kind === "host_reply" && push.eventId) read(queryKeys.reviews(push.eventId));
      if (push?.kind === "event_changed" || push?.kind === "event_called_off") {
        // The page may be held under a slug, and any list may have the event, so all of them count as old.
        read(queryKeys.events());
        read(queryKeys.saves());
        read(queryKeys.editions());
        read(queryKeys.placePages());
      }
    };
    native.setForegroundHandler(async (data) => {
      refresh(parsePushData(data));
      return FOREGROUND;
    });
    // The tap that started the app is handed over before `onTap` returns; every later one comes after.
    let starting = true;
    const stop = native.onTap((data) => {
      const payload = parsePushData(data);
      // A push that came while the app was closed told nobody here.
      refresh(payload);
      // A reminder this phone gave is not counted, here or as a view from a notice: it would say when the person leaves.
      if (payload !== null && payload.noticeId !== LEAVE_NOTICE) telemetry(prefs).track("notification_opened", { kind: payload.kind });
      if (starting && resolveTapRoute(data) !== "/") startLanding();
      closeInApp();
      router.navigate(resolveTapRoute(data) as Parameters<typeof router.navigate>[0]);
    });
    starting = false;
    return stop;
  }, [native, router, queryClient, prefs]);

  // `asked` re-runs this after the settings page's question, a new token, or a return to the app, so a fresh grant reaches the server.
  useEffect(() => {
    if (!signedIn || !push) return;
    // The channels exist before Android 13 can show its own question, so they are made first.
    void native
      .setUpChannels()
      .catch(() => undefined)
      .then(() => registerDevice({ api, prefs, native, pushEnabled: push, userId, mayAsk: false }))
      .catch(() => undefined);
  }, [api, prefs, native, signedIn, push, userId, asked]);
}
