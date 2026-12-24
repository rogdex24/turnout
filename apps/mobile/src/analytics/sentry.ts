import type { ReactNativeOptions } from "@sentry/react-native";
import { scrubBreadcrumb, scrubSentryEvent, scrubSentryTransaction } from "./scrub";
import type { SentryHandle } from "./telemetry";

export interface SentrySettings {
  dsn: string;
  environment: string;
  release?: string;
}

interface SentryScope {
  clearBreadcrumbs(): unknown;
  clear(): unknown;
}

export interface SentrySdk {
  init(options: ReactNativeOptions): void;
  close(): Promise<unknown>;
  captureException(error: unknown): unknown;
  getCurrentScope(): SentryScope;
  getIsolationScope(): SentryScope;
  getGlobalScope(): SentryScope;
}

/**
 * Error reports, and timings for one screen load in ten. No default PII, no replay, no screenshots: PostHog does the recordings.
 * The three hooks remove the person, request bodies, queries and tokens, and hide phone numbers in any text. While `on` is false they
 * drop everything: the SDK keeps taking breadcrumbs after it was closed, and sends what it still holds while it closes.
 */
export function sentryOptions({ dsn, environment, release }: SentrySettings, on: () => boolean): ReactNativeOptions {
  return {
    dsn,
    environment,
    ...(release === undefined ? {} : { release }),
    sendDefaultPii: false,
    tracesSampleRate: 0.1,
    replaysSessionSampleRate: 0,
    replaysOnErrorSampleRate: 0,
    attachScreenshot: false,
    attachViewHierarchy: false,
    // On iPhone the native part would list every request with its query, past the three hooks. The JS side lists them scrubbed.
    enableNetworkBreadcrumbs: false,
    beforeSend: (event) => (on() ? scrubSentryEvent(event) : null),
    beforeSendTransaction: (event) => (on() ? scrubSentryTransaction(event) : null),
    beforeBreadcrumb: (crumb) => (on() ? scrubBreadcrumb(crumb) : null),
  };
}

/** The real SDK, loaded only when it is started, after consent. */
function realSdk(): SentrySdk {
  return require("@sentry/react-native") as typeof import("@sentry/react-native");
}

export function startSentry(settings: SentrySettings, sdk: SentrySdk = realSdk()): SentryHandle {
  let on = true;
  sdk.init(sentryOptions(settings, () => on));
  return {
    async stop() {
      on = false;
      try {
        // The scopes outlive the SDK, so the next one would send what they hold. `clear` leaves the native breadcrumbs.
        for (const scope of [sdk.getCurrentScope(), sdk.getIsolationScope(), sdk.getGlobalScope()]) {
          scope.clearBreadcrumbs();
          scope.clear();
        }
      } finally {
        await sdk.close();
      }
    },
    captureException: (error) => void sdk.captureException(error),
  };
}
