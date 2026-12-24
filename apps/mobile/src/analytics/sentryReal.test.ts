/** The real Sentry SDK behind our gate, with only the way out faked: what a report carries after a no and a later yes. */
import * as real from "@sentry/react-native";
import { memoryKv } from "../api/prefs";
import { type SentrySdk, startSentry } from "./sentry";
import { type AnalyticsClient, createTelemetry } from "./telemetry";

let sent: string[] = [];
beforeEach(() => {
  sent = [];
});
const sdk: SentrySdk = {
  ...real,
  init: (options) =>
    real.init({
      ...options,
      enableNative: false,
      defaultIntegrations: false,
      transport: () => ({
        send: async (envelope) => {
          sent.push(JSON.stringify(envelope));
          return {};
        },
        flush: async () => true,
      }),
    }),
};

test.each([
  ["before the SDK has closed", false],
  ["once it has", true],
])("nothing noted before or during a no is in a report when the next yes comes %s", async (_name, closed) => {
  const telemetry = createTelemetry({
    config: { sentryDsn: "https://k@o1.ingest.example.com/1" },
    prefs: memoryKv(),
    makeClient: () => ({}) as AnalyticsClient,
    makeSentry: (dsn) => startSentry({ dsn, environment: "e2e" }, sdk),
    forgetClient: () => undefined,
  });
  const later = () => new Promise((resolve) => setTimeout(resolve, 30));
  telemetry.setConsent(true);
  real.addBreadcrumb({ message: "first yes" });
  telemetry.setConsent(false);
  real.addBreadcrumb({ message: "after the no" });
  real.captureException(new Error("during the no"));
  if (closed) await later();
  telemetry.setConsent(true);
  await later();
  real.addBreadcrumb({ message: "second yes" });
  telemetry.reportError(new Error("after the yes"));
  await later();
  const all = sent.join("\n");
  expect(all).toContain("after the yes");
  expect(all).toContain("second yes");
  expect(all).not.toContain("first yes");
  expect(all).not.toContain("after the no");
  expect(all).not.toContain("during the no");
});
