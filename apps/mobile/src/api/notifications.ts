import { registerDeviceResponseSchema } from "@turnout/contract/app/devices";
import { z } from "zod";
import { parsePushData, routeForNotice, UNKNOWN_PUSH_ROUTE } from "@/model/notificationRoute";
import type { ApiClient } from "./client";
import { type KeyValueStore, PREF_KEYS } from "./prefs";

export type PushPermission = { status: "granted" | "denied" | "undetermined"; canAskAgain: boolean };

/**
 * What the phone says, as the app reads it. Android 13 and up starts with notifications off, and Expo calls that "denied" on a phone
 * nobody has asked, so Expo's own status is not read: while the system can still ask, the question is open.
 */
export function pushPermission({ granted, canAskAgain }: { granted: boolean; canAskAgain: boolean }): PushPermission {
  return { status: granted ? "granted" : canAskAgain ? "undetermined" : "denied", canAskAgain };
}

/** What the app needs of the phone's notification service, so the rules below can be tested without a phone. */
export interface PushNative {
  platform: "android" | "ios" | "other";
  permission(): Promise<PushPermission>;
  requestPermission(): Promise<PushPermission>;
  /** The Expo push token (`ExponentPushToken[...]`). Throws when the build has no EAS project or no Firebase file. */
  expoToken(): Promise<string>;
  setUpChannels(): Promise<void>;
  /** Calls `handler` with the data of each notification the person taps, including the one that started the app. Returns the way to stop. */
  onTap(handler: (data: unknown) => void): () => void;
  /** Decides, for a push that arrives with the app open, whether the phone shows it. */
  setForegroundHandler(decide: (data: unknown) => Promise<ForegroundBehavior>): void;
  /** Calls `listener` when the push service replaces this phone's token. Returns the way to stop. */
  onTokenChange(listener: () => void): () => void;
}

export type RegisterOutcome =
  | { kind: "registered"; deviceId: string }
  | { kind: "unchanged" }
  | { kind: "skipped"; reason: "platform_off" | "not_asked" | "denied" | "no_token" };

const StoredDevice = z.object({ userId: z.string(), token: z.string(), deviceId: z.string() });

function readStored(prefs: KeyValueStore) {
  const raw = prefs.getString(PREF_KEYS.pushDevice);
  if (raw === undefined) return null;
  try {
    const parsed = StoredDevice.safeParse(JSON.parse(raw));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

export interface RegisterInput {
  api: ApiClient;
  prefs: KeyValueStore;
  native: PushNative;
  /** `GET /config` `push`: the server's word on which platforms it sends to. iOS is off until an Apple account exists. */
  pushEnabled: { android: boolean; ios: boolean };
  userId: string | null;
  /** True only when the person just said yes to our own question, so the system's permission question may be asked now. */
  mayAsk: boolean;
}

/**
 * Whether the server has this phone's token: `done` once it does, `failed` when the token lookup or the request did not work although
 * the system allows notifications, `none` before that or when nothing is to be sent. Settings shows `failed` apart from the permission.
 */
export type PushRegistration = "none" | "done" | "failed";

let registration: PushRegistration = "none";
const registrationListeners = new Set<() => void>();

export const pushRegistration = (): PushRegistration => registration;

export function noteRegistration(next: PushRegistration): void {
  if (registration === next) return;
  registration = next;
  for (const listener of registrationListeners) listener();
}

export function onRegistrationChange(listener: () => void): () => void {
  registrationListeners.add(listener);
  return () => void registrationListeners.delete(listener);
}

/**
 * Gives the server this phone's push token, once per person and token. Android only while the server says so: iOS never registers,
 * and the person reads their notices on open instead. A person who said no is not asked again by the app, and nothing is sent. The
 * outcome is kept in `pushRegistration`.
 */
export async function registerDevice(input: RegisterInput): Promise<RegisterOutcome> {
  try {
    const outcome = await register(input);
    noteRegistration(outcome.kind !== "skipped" ? "done" : outcome.reason === "no_token" ? "failed" : "none");
    return outcome;
  } catch (error) {
    noteRegistration("failed");
    throw error;
  }
}

async function register({ api, prefs, native, pushEnabled, userId, mayAsk }: RegisterInput): Promise<RegisterOutcome> {
  if (native.platform === "other" || !pushEnabled[native.platform] || userId === null) return { kind: "skipped", reason: "platform_off" };
  let permission = await native.permission();
  if (permission.status === "undetermined" && permission.canAskAgain) {
    if (!mayAsk) return { kind: "skipped", reason: "not_asked" };
    permission = await native.requestPermission();
  }
  if (permission.status !== "granted") return { kind: "skipped", reason: "denied" };

  let token: string;
  try {
    token = await native.expoToken();
  } catch {
    return { kind: "skipped", reason: "no_token" };
  }
  const stored = readStored(prefs);
  if (stored && stored.userId === userId && stored.token === token) return { kind: "unchanged" };

  const { deviceId } = await api.request({
    method: "POST",
    path: "/devices",
    body: { expoPushToken: token, platform: native.platform },
    schema: registerDeviceResponseSchema,
  });
  prefs.set(PREF_KEYS.pushDevice, JSON.stringify({ userId, token, deviceId }));
  return { kind: "registered", deviceId };
}

const permissionListeners = new Set<() => void>();

/** The settings page's question was answered yes and the system asked: the registration runs again, so a grant reaches the server. */
export function permissionChanged(): void {
  for (const listener of permissionListeners) listener();
}

export function onPermissionChanged(listener: () => void): () => void {
  permissionListeners.add(listener);
  return () => void permissionListeners.delete(listener);
}

/**
 * Takes this phone's device off the server at sign-out. Call it when sign-out starts: it reads the stored device then and forgets it,
 * because the wipe empties the stored facts before the call is made. The call it returns runs afterwards with an access token the
 * session no longer holds. Only the sign-out route removes devices on the server, so this call is what does it; it is best effort:
 * a phone with no network signs out anyway.
 */
export function removeDeviceOnSignOut(api: ApiClient, prefs: KeyValueStore): (accessToken: string) => Promise<void> {
  const stored = readStored(prefs);
  prefs.remove(PREF_KEYS.pushDevice);
  noteRegistration("none");
  return async (accessToken) => {
    if (stored === null) return;
    try {
      await api.request({
        method: "DELETE",
        path: `/devices/${encodeURIComponent(stored.deviceId)}`,
        auth: false,
        headers: { authorization: `Bearer ${accessToken}` },
        schema: z.void(),
      });
    } catch {
      // A device the server no longer has, or no network: either way the person is signed out.
    }
  };
}

/** Where a tap goes. Push data that is not ours opens Home. */
export function resolveTapRoute(data: unknown): string {
  const payload = parsePushData(data);
  return payload === null ? UNKNOWN_PUSH_ROUTE : routeForNotice(payload);
}

export interface ForegroundBehavior {
  shouldShowBanner: boolean;
  shouldShowList: boolean;
  shouldPlaySound: boolean;
  shouldSetBadge: boolean;
}

/** A push that arrives with the app open is shown. */
export const FOREGROUND: ForegroundBehavior = {
  shouldShowBanner: true,
  shouldShowList: true,
  shouldPlaySound: true,
  shouldSetBadge: false,
};
