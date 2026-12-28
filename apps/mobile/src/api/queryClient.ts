import { onlineManager, QueryClient, type QueryKey } from "@tanstack/react-query";
import { isApiError } from "../model/apiError";
import type { Connectivity } from "./connectivity";
import { STALE_TIMES } from "./keys";

/**
 * How long the disk cache is good for after the app was last used. A page opened on Thursday is read at the door on Saturday, with no signal, so
 * it covers the days between planning and going. Everything restored is asked for again once there is a network. Kept in memory as long,
 * or a restored query would be collected. A timer holds at most 24.8 days.
 */
export const CACHE_MAX_AGE_MS = 14 * 24 * 60 * 60 * 1000;

/** Offline and server errors are worth another go; a 4xx will answer the same way again. */
export function shouldRetry(failureCount: number, error: unknown): boolean {
  if (failureCount >= 2) return false;
  return isApiError(error) && (error.kind === "server" || error.kind === "offline");
}

/**
 * A query sends its first request even while the client says offline, and only its retries wait for the network, so a refresh can
 * still find the server when the device's network state lags behind. Screens still see `paused` after that first failure. Mutations
 * wait for an answer.
 */
export function createAppQueryClient(): QueryClient {
  const client = new QueryClient({
    defaultOptions: {
      queries: { gcTime: CACHE_MAX_AGE_MS, retry: shouldRetry, refetchOnReconnect: true, networkMode: "offlineFirst" },
      mutations: { gcTime: CACHE_MAX_AGE_MS, retry: 0 },
    },
  });
  for (const { prefix, staleTime } of STALE_TIMES) client.setQueryDefaults(prefix, { staleTime });
  return client;
}

/**
 * Changes one cached query before the server has answered, and returns the undo. Both touch only the query the change began on:
 * sign-out clears the cache, and after it the same key is the next person's.
 */
export async function changeCached<T>(
  queryClient: QueryClient,
  queryKey: QueryKey,
  change: (data: T | undefined) => T | undefined,
): Promise<() => void> {
  const cached = () => queryClient.getQueryCache().find({ queryKey, exact: true });
  const query = cached();
  await queryClient.cancelQueries({ queryKey });
  if (query === undefined || cached() !== query) return () => undefined;
  const before = queryClient.getQueryData<T>(queryKey);
  queryClient.setQueryData<T>(queryKey, change);
  return () => {
    if (cached() === query) queryClient.setQueryData<T>(queryKey, before);
  };
}

/** The device's own view of its network: whether it has one now, and a feed of changes. `api/networkNative.ts` reads expo-network. */
export interface NetworkSource {
  current(): Promise<boolean>;
  subscribe(listener: (connected: boolean) => void): () => void;
}

/** How long the app waits before asking the server again while the device has signal but the API gave no answer. The last repeats. */
export const PROBE_BACKOFF_MS = [5_000, 15_000, 30_000, 60_000] as const;

/**
 * The client's view of the network. A failed call pauses retries and writes, an answer resumes them, and the device's own network
 * events do too, so signal coming back resumes paused writes without waiting for another read. A device with no network is offline
 * whatever the API last said. The offline bar still reads `connectivity`, which only an API answer clears. While the device has
 * signal and the API is silent, nothing else sends a request, so `probe` asks the server again on a backoff until one answers.
 */
export function followConnectivity(
  connectivity: Connectivity,
  queryClient: QueryClient,
  network?: NetworkSource,
  probe?: () => Promise<unknown>,
): () => void {
  let device = true;
  let stopped = false;
  let probes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const scheduleProbe = () => {
    clearTimeout(timer);
    if (stopped || !probe || !device || !connectivity.isOffline()) {
      probes = 0;
      return;
    }
    const wait = PROBE_BACKOFF_MS[Math.min(probes, PROBE_BACKOFF_MS.length - 1)];
    probes += 1;
    timer = setTimeout(() => void probe().catch(() => {}), wait);
  };
  onlineManager.setOnline(!connectivity.isOffline());
  const stopApi = connectivity.subscribe(() => {
    onlineManager.setOnline(device && !connectivity.isOffline());
    if (device && !connectivity.isOffline()) void queryClient.resumePausedMutations();
    scheduleProbe();
  });
  const onDevice = (connected: boolean) => {
    if (stopped || connected === device) return;
    device = connected;
    onlineManager.setOnline(connected);
    scheduleProbe();
  };
  const stopDevice = network?.subscribe(onDevice);
  void network?.current().then(onDevice, () => {});
  return () => {
    stopped = true;
    clearTimeout(timer);
    stopApi();
    stopDevice?.();
  };
}

/**
 * For Try again. A read that waits for the network would only be joined by `refetch` and go on waiting, up to a minute for the next
 * probe. This sends it now; if there is still no network, its failure puts the client back to offline.
 */
export function resumeReads(): void {
  onlineManager.setOnline(true);
}
