import { onlineManager } from "@tanstack/react-query";
import { offlineError } from "../model/apiError";
import { createConnectivity } from "./connectivity";
import { queryKeys } from "./keys";
import { followConnectivity, PROBE_BACKOFF_MS, shouldRetry } from "./queryClient";
import { clearTestClients, testQueryClient } from "./testing";

afterEach(() => clearTestClients());

describe("retry", () => {
  it("retries offline and server failures twice, and nothing else", () => {
    expect(shouldRetry(0, offlineError())).toBe(true);
    expect(shouldRetry(1, offlineError())).toBe(true);
    expect(shouldRetry(2, offlineError())).toBe(false);
    expect(shouldRetry(0, new Error("boom"))).toBe(false);
  });
});

describe("defaults", () => {
  it("applies the stale time by key", () => {
    const client = testQueryClient();
    expect(client.getQueryDefaults(queryKeys.config()).staleTime).toBe(3_600_000);
    expect(client.getQueryDefaults(queryKeys.eventDetail("g")).staleTime).toBe(60_000);
  });
});

describe("followConnectivity", () => {
  afterEach(() => onlineManager.setOnline(true));

  it("pauses when a call fails and resumes when one answers", () => {
    const connectivity = createConnectivity();
    const stop = followConnectivity(connectivity, testQueryClient());
    connectivity.report(false);
    expect(onlineManager.isOnline()).toBe(false);
    connectivity.report(true);
    expect(onlineManager.isOnline()).toBe(true);
    stop();
    connectivity.report(false);
    expect(onlineManager.isOnline()).toBe(true);
  });

  // offline-home on a device: after one failed call the client said offline, a pull to refresh sent nothing, and the bar never went.
  it("still sends a refresh while offline, so the first answer can bring the app back online", async () => {
    const connectivity = createConnectivity();
    const client = testQueryClient();
    const stop = followConnectivity(connectivity, client);
    connectivity.report(false);
    let calls = 0;
    const data = await client.fetchQuery({
      queryKey: ["events", "list", "probe"],
      queryFn: () => {
        calls += 1;
        connectivity.report(true);
        return "answer";
      },
    });
    expect(data).toBe("answer");
    expect(calls).toBe(1);
    expect(onlineManager.isOnline()).toBe(true);
    stop();
  });
});

describe("followNetwork", () => {
  afterEach(() => onlineManager.setOnline(true));

  function fakeNetwork() {
    let emit: (connected: boolean) => void = () => {};
    return {
      network: {
        current: async () => true,
        subscribe(listener: (connected: boolean) => void) {
          emit = listener;
          return () => {
            emit = () => {};
          };
        },
      },
      emit: (connected: boolean) => emit(connected),
    };
  }

  // M1: with only API replies driving it, a person who got signal back on a screen with fresh data kept paused writes until a read.
  it("goes back online when the device reconnects, with no request in between", async () => {
    const connectivity = createConnectivity();
    const { network, emit } = fakeNetwork();
    const stop = followConnectivity(connectivity, testQueryClient(), network);
    connectivity.report(false);
    expect(onlineManager.isOnline()).toBe(false);
    emit(false);
    emit(true);
    expect(onlineManager.isOnline()).toBe(true);
    // The offline bar still follows the API: only an answer clears it.
    expect(connectivity.isOffline()).toBe(true);
    // A call that still finds no server pauses the writes again.
    connectivity.report(false);
    expect(onlineManager.isOnline()).toBe(false);
    stop();
  });

  it("stays offline while the device has no network, whatever the API last said", () => {
    const connectivity = createConnectivity();
    const { network, emit } = fakeNetwork();
    const stop = followConnectivity(connectivity, testQueryClient(), network);
    emit(false);
    connectivity.report(true);
    expect(onlineManager.isOnline()).toBe(false);
    stop();
  });
});

describe("probe", () => {
  afterEach(() => {
    jest.useRealTimers();
    onlineManager.setOnline(true);
  });

  // On a phone: the server went away and came back while Wi-Fi stayed up. Every read and write was paused, so nothing asked again
  // and the app said offline until the network itself changed.
  it("asks the server again on a backoff while the device has signal, and stops once it answers", async () => {
    jest.useFakeTimers();
    const connectivity = createConnectivity();
    let answers = false;
    const probe = jest.fn(async () => connectivity.report(answers));
    const stop = followConnectivity(connectivity, testQueryClient(), undefined, probe);
    connectivity.report(false);
    await jest.advanceTimersByTimeAsync((PROBE_BACKOFF_MS[0] ?? 0) - 1);
    expect(probe).not.toHaveBeenCalled();
    await jest.advanceTimersByTimeAsync(1);
    expect(probe).toHaveBeenCalledTimes(1);
    // Still no server: the next try waits longer.
    await jest.advanceTimersByTimeAsync((PROBE_BACKOFF_MS[1] ?? 0) - 1);
    expect(probe).toHaveBeenCalledTimes(1);
    answers = true;
    await jest.advanceTimersByTimeAsync(1);
    expect(probe).toHaveBeenCalledTimes(2);
    expect(connectivity.isOffline()).toBe(false);
    expect(onlineManager.isOnline()).toBe(true);
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(probe).toHaveBeenCalledTimes(2);
    stop();
  });

  it("does not ask while the device has no network", async () => {
    jest.useFakeTimers();
    const connectivity = createConnectivity();
    let emit: (connected: boolean) => void = () => {};
    const network = {
      current: async () => true,
      subscribe(listener: (connected: boolean) => void) {
        emit = listener;
        return () => {};
      },
    };
    const probe = jest.fn(async () => undefined);
    const stop = followConnectivity(connectivity, testQueryClient(), network, probe);
    await jest.advanceTimersByTimeAsync(0);
    emit(false);
    connectivity.report(false);
    await jest.advanceTimersByTimeAsync(10 * 60_000);
    expect(probe).not.toHaveBeenCalled();
    stop();
  });
});
