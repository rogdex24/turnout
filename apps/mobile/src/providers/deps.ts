import type { QueryClient } from "@tanstack/react-query";
import type { Persister } from "@tanstack/react-query-persist-client";
import { createSession, revokeOnServer, type Session } from "../api/auth";
import { type ApiClient, createApiClient, fetchTransport, type Transport } from "../api/client";
import { fetchConfig } from "../api/config";
import { type Connectivity, createConnectivity } from "../api/connectivity";
import { removeDeviceOnSignOut } from "../api/notifications";
import { cacheBuster, createCachePersister } from "../api/persister";
import type { KeyValueStore } from "../api/prefs";
import { createAppQueryClient, followConnectivity, type NetworkSource } from "../api/queryClient";
import type { SecretStore } from "../api/secureStorage";
import { createLocalWipe, type LocalWipe } from "../api/signOut";
import { createStats, type Stats } from "../api/stats";
import { createStubWhatsAppOtp, type WhatsAppOtp } from "../api/whatsappOtp";
import { createLocalFlags, type LocalFlags } from "./localFlags";

/** Everything the screens reach through context. Built once at start by `bootApp`, or by tests from in-memory parts. */
export interface AppDeps {
  session: Session;
  /** The keychain. The session keeps the refresh token here; sign-in keeps the code challenge it is waiting on. */
  secure: SecretStore;
  api: ApiClient;
  /** Our own count of views and searches, for every member. PostHog is apart from it (`@/analytics`). */
  stats: Stats;
  connectivity: Connectivity;
  queryClient: QueryClient;
  persister: Persister;
  /** The buster for the disk cache as this run started: the app version and the person who was signed in. */
  buster: string;
  prefs: KeyValueStore;
  localFlags: LocalFlags;
  /** The local half of sign-out. Deletion asks it to forget the welcome cards too. */
  wipe: LocalWipe;
  whatsappOtp: WhatsAppOtp;
  appVersion: string;
}

export interface DepParts {
  secure: SecretStore;
  prefs: KeyValueStore;
  /** The encrypted store for the query cache. */
  cacheStore: KeyValueStore;
  origin: string;
  transport?: Transport;
  appVersion: string;
  /** The native handshake on Android. Left out, a stub does nothing and the code is typed or pasted. */
  whatsappOtp?: WhatsAppOtp;
  queryClient?: QueryClient;
  /** The device's network events. Tests leave it out, and only API answers move the online state. */
  network?: NetworkSource;
  now?: () => number;
  /** Empties the image cache at sign-out. Tests leave it out. */
  clearImages?: () => Promise<void>;
  /** Deletes the files the person picked, which sit under the cache folder. Tests leave it out. */
  clearPickedFiles?: () => Promise<void>;
  /** Takes the delivered notifications and the badge off the phone. Tests leave it out. */
  clearNotifications?: () => Promise<void>;
  /** Stops Sentry and PostHog at sign-out. Tests leave it out. */
  stopTelemetry?: () => void;
}

/** The one wiring of session, client, cache and local flags. The sign-out hook wipes the phone (cache, small facts, unsent counts, images, picked files, notifications, the answers to the usage and location questions), so the next person on it starts clean. */
export async function createAppDeps(parts: DepParts): Promise<AppDeps> {
  const { secure, prefs, cacheStore, origin, transport = fetchTransport, appVersion } = parts;
  const connectivity = createConnectivity();
  const queryClient = parts.queryClient ?? createAppQueryClient();
  const localFlags = createLocalFlags(prefs);

  // The session needs the client to end itself on the server, and the client needs the session for tokens.
  let api: ApiClient;
  const session = createSession({
    secure,
    prefs,
    origin,
    transport,
    now: parts.now,
    connectivity,
    // The phone's push device goes first, and the server ends the session's devices too. Both run in the background after the local
    // wipe, so the device is read now: the wipe empties the stored facts.
    startRevoke: () => {
      const removeDevice = removeDeviceOnSignOut(api, prefs);
      return async (accessToken) => {
        await removeDevice(accessToken);
        await revokeOnServer(api)(accessToken);
      };
    },
    // A sign-out the server never confirmed is sent again; ending the session ends its devices on the server too.
    retryRevoke: (accessToken) => revokeOnServer(api)(accessToken),
  });
  api = createApiClient({ origin, session, connectivity, transport });
  const stats = createStats({ api, signedIn: () => session.getState().status === "signed_in" });

  const persister = createCachePersister(cacheStore, {
    buster: () => cacheBuster(appVersion, session.getState().userId),
    signedIn: () => session.getState().userId !== null,
  });
  const wipe = createLocalWipe({
    prefs,
    queryClient,
    persister,
    flags: localFlags,
    stats,
    clearImages: parts.clearImages ?? (async () => {}),
    clearPickedFiles: parts.clearPickedFiles ?? (async () => {}),
    clearNotifications: parts.clearNotifications ?? (async () => {}),
    stopTelemetry: parts.stopTelemetry ?? (() => {}),
  });
  // A session refused at refresh ends with no token to call the server; the wipe empties the stored device with the other prefs.
  session.onSignedOut(() => wipe.run());
  await session.load();
  followConnectivity(connectivity, queryClient, parts.network, () => fetchConfig(api));
  void session.retryPendingRevoke();
  connectivity.subscribe(() => {
    if (connectivity.isOffline()) return;
    void session.retryPendingRevoke();
    void stats.flush();
  });

  return {
    session,
    secure,
    api,
    stats,
    connectivity,
    queryClient,
    persister,
    buster: cacheBuster(appVersion, session.getState().userId),
    prefs,
    localFlags,
    wipe,
    whatsappOtp: parts.whatsappOtp ?? createStubWhatsAppOtp(),
    appVersion,
  };
}
