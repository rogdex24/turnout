import { dehydrate, MutationObserver, onlineManager } from "@tanstack/react-query";
import { render, waitFor } from "@testing-library/react-native";
import { Text } from "react-native";
import type { Replayable } from "../api/mutations";
import { CACHE_STORE_KEY, cacheBuster, dehydrateOptions } from "../api/persister";
import { memoryKv } from "../api/prefs";
import { clearTestClients, json, testQueryClient } from "../api/testing";
import { AppProviders } from "./AppProviders";
import { createTestApp, meFixture, TEST_USER } from "./testing";

afterEach(() => {
  onlineManager.setOnline(true);
  clearTestClients();
});

/** The disk cache as a run that checked in with no network left it: one paused check-in. */
function cacheWithPausedCheckin() {
  onlineManager.setOnline(false);
  const before = testQueryClient();
  before.setMutationDefaults(["checkin"], { mutationFn: async () => ({}), networkMode: "online" });
  const observer = new MutationObserver<unknown, Error, Replayable<{ groupId: string }>>(before, { mutationKey: ["checkin"] });
  void observer.mutate({ clientId: "client-1", payload: { groupId: "g1" } }).catch(() => {});
  const store = memoryKv();
  const clientState = dehydrate(before, dehydrateOptions);
  store.set(CACHE_STORE_KEY, JSON.stringify({ buster: cacheBuster("0.0.0-test", TEST_USER), timestamp: Date.now(), clientState }));
  onlineManager.setOnline(true);
  return store;
}

// M2: a check-in saved offline came back from disk paused, and with the app already online and focused nothing sent it.
it("sends a write saved offline once the cache is restored, when the app is already online", async () => {
  const cacheStore = cacheWithPausedCheckin();
  const app = await createTestApp({ me: meFixture(), cacheStore, routes: { "POST /groups/g1/checkin": json(200, { checkedIn: true }) } });
  await render(
    <AppProviders deps={app.deps}>
      <Text>open</Text>
    </AppProviders>,
  );
  await waitFor(() => expect(app.transport.calls.some((call) => call.url.endsWith("/groups/g1/checkin"))).toBe(true));
});
