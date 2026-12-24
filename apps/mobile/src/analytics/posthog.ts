import type { PostHog, PostHogOptions } from "posthog-react-native";
import type { KeyValueStore } from "../api/prefs";
import { forbiddenKey } from "./events";
import { scrubRecord } from "./scrub";
import type { AnalyticsClient } from "./telemetry";

const US_HOST = "https://us.i.posthog.com";

/**
 * `EXPO_PUBLIC_POSTHOG_HOST` as the SDK should get it. A value that starts with `/` is a path on the API server: the e2e build points
 * PostHog at the seeded server's capture sink (`/api/app/v1/__test/posthog`), whose address differs per platform and is only known at
 * run time. Any other value, a real host in a release build, is used as written.
 */
export function resolvePosthogHost(host: string | undefined, apiBase: () => string): string | undefined {
  if (host === undefined || !host.startsWith("/")) return host;
  return apiBase().replace(/\/+$/, "") + host;
}

/**
 * Text scrubbed, a `url` without its query, and no property of ours that names a place or a person. PostHog's own keys start with
 * `$` and keep their shape. `allowed` is for the person, on whom the area is the one fact we set.
 */
function filtered<P extends object>(properties: P, allowed?: "area"): P {
  const kept = Object.entries(properties).filter(
    ([key, value]) => key.startsWith("$") || key === allowed || forbiddenKey({ [key]: value }) === null,
  );
  return scrubRecord(Object.fromEntries(kept)) as P;
}

/**
 * The client is built only after consent, and it is on from the start. The recording hides all text and every picture, and takes no
 * console lines and no request addresses: the native side sends it without passing `before_send`. Rage taps are off for the same
 * reason, and because a double tap on a reel is a save. The push options are off because PostHog would otherwise register the phone's
 * push token. Crashes stay with Sentry.
 */
export function posthogOptions({ host, store }: { host?: string; store: KeyValueStore }): PostHogOptions {
  return {
    host: host ?? US_HOST,
    captureAppLifecycleEvents: true,
    persistence: "file",
    customStorage: { getItem: (key) => store.getString(key) ?? null, setItem: (key, value) => store.set(key, value) },
    disableGeoip: true,
    enableSessionReplay: true,
    sessionReplayConfig: {
      maskAllTextInputs: true,
      maskAllImages: true,
      // Read on iPhone only. On Android either of the two above hides a web view too (`maskRule` in posthog-android 3.74.2).
      maskAllSandboxedViews: true,
      captureLog: false,
      captureNetworkTelemetry: false,
    },
    disableSurveys: false,
    rageClickConfig: { enabled: false },
    capturePushNotificationSubscriptions: false,
    capturePushNotificationOpened: false,
    errorTracking: { autocapture: false },
    // Every event passes here on its way out, ours and the SDK's.
    before_send: (event) => ({
      ...event,
      properties: event.properties && filtered(event.properties),
      $set: event.$set && filtered(event.$set, "area"),
      $set_once: event.$set_once && filtered(event.$set_once, "area"),
    }),
  };
}

/**
 * The real client. The package is loaded here, when consent has been given, so a start without consent never reads it. One is made per
 * run of the app and kept: the SDK never lets go of its app state listeners, and two clients would write over each other's store.
 */
export function createPostHogClient({ key, host, store }: { key: string; host?: string; store: KeyValueStore }): AnalyticsClient {
  const { PostHog: Client } = require("posthog-react-native") as typeof import("posthog-react-native");
  const sdk = new Client(key, posthogOptions({ host, store }));
  // The SDK checks consent when an event is made, not when it is sent, and a reset asks for the new person's flags. While opted out
  // every request is refused here instead, with an answer the SDK does not try again. The native part has requests of its own that do
  // not pass here: the rest of a recording, and after a sign-out one request for flags under a new random id, with no member id in it.
  // On iPhone that one also has a device id, which the SDK keeps through a sign-out.
  const send = sdk.fetch.bind(sdk);
  sdk.fetch = async (url, options) =>
    sdk.optedOut ? { status: 403, text: async () => "Usage data is off", json: async () => ({}) } : send(url, options);
  let stopped = false;

  return {
    sdk,
    on() {
      void sdk.optIn();
      // The first recording starts by itself, on the project's own rules.
      if (stopped) void sdk.startSessionRecording();
      stopped = false;
    },
    off() {
      stopped = true;
      void sdk.stopSessionRecording();
      // The SDK's name for events waiting to go. Its own opt-out keeps them.
      sdk.setPersistedProperty("queue" as Parameters<PostHog["setPersistedProperty"]>[0], null);
      void sdk.optOut();
    },
    reset() {
      sdk.reset();
      void sdk.optOut();
    },
    capture: (event, properties) => sdk.capture(event, properties),
    identify: (memberId) => sdk.identify(memberId),
    setArea: (area) => sdk.setPersonProperties({ area }),
    screen: (name) => void sdk.screen(name),
    tap: (testID) => sdk.autocapture("touch", [{ tag_name: testID, attr__testID: testID }], {}),
  };
}
