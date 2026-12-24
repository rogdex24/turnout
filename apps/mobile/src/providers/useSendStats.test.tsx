import { act, render, waitFor } from "@testing-library/react-native";
import { AppState, type AppStateStatus } from "react-native";
import { clearTestClients } from "@/api/testing";
import { AppProviders } from "./AppProviders";
import { createTestApp, meFixture } from "./testing";
import { useSendStats } from "./useSendStats";

afterEach(clearTestClients);

function Probe() {
  useSendStats();
  return null;
}

async function open() {
  const heard: ((state: AppStateStatus) => void)[] = [];
  jest.spyOn(AppState, "addEventListener").mockImplementation((_type, handler) => {
    heard.push(handler as (state: AppStateStatus) => void);
    return { remove: () => undefined };
  });
  const app = await createTestApp({ me: meFixture() });
  await render(
    <AppProviders deps={app.deps}>
      <Probe />
    </AppProviders>,
  );
  const sent = () => app.transport.callsTo("POST /stats");
  return { ...app, sent, go: (state: AppStateStatus) => act(async () => heard.forEach((listener) => void listener(state))) };
}

it("sends what is waiting when the app leaves the screen, and not when it is only covered", async () => {
  const app = await open();
  app.deps.stats.view("event", "ev-1", "home");
  await app.go("inactive");
  expect(app.sent()).toHaveLength(0);
  await app.go("background");
  await waitFor(() => expect(app.sent()).toHaveLength(1));
});

it("sends what a dead network kept once an answer comes again", async () => {
  const app = await open();
  app.transport.set("POST /stats", [new TypeError("Network request failed"), { status: 204, text: "", retryAfter: null }]);
  app.deps.stats.view("event", "ev-1", "home");
  await app.deps.stats.flush();
  expect(app.deps.connectivity.isOffline()).toBe(true);
  app.deps.connectivity.report(true);
  await waitFor(() => expect(app.sent()).toHaveLength(2));
  expect(app.sent()[1]?.body).toBe(app.sent()[0]?.body);
});
