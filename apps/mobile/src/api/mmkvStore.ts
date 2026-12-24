import { getRandomBytes } from "expo-crypto";
import { createMMKV } from "react-native-mmkv";
import type { KeyValueStore } from "./prefs";
import { ensureCacheKey, type SecretStore } from "./secureStorage";

/** Small facts that are not secret (welcome seen, accepted notice version, whose cache this is). Plain MMKV; nothing sensitive goes here. */
/** Holds only the install mark (see `forgetSecretsFromAnOldInstall`). Nothing clears it, so it goes only with the app. */
export function openInstallMark(): KeyValueStore {
  return createMMKV({ id: "turnout-install" });
}

export function openPrefs(): KeyValueStore {
  return createMMKV({ id: "turnout-prefs" });
}

/** What PostHog keeps between launches: its ids, the member id after a yes, and events not sent yet. Emptied at sign-out. */
export function openPostHogStore(): KeyValueStore {
  return createMMKV({ id: "turnout-posthog" });
}

/** The query cache file: AES-256 with a key that only the keychain holds, so the file on disk reads as noise. */
export async function openCacheStore(secure: SecretStore): Promise<KeyValueStore> {
  const encryptionKey = await ensureCacheKey(secure, getRandomBytes);
  return createMMKV({ id: "turnout-cache", encryptionKey, encryptionType: "AES-256" });
}
