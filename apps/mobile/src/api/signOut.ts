import type { QueryClient } from "@tanstack/react-query";
import type { Persister } from "@tanstack/react-query-persist-client";
import { forgetPlace } from "./location";
import { type KeyValueStore, PREF_KEYS, welcomeSeen } from "./prefs";

export interface LocalWipeParts {
  prefs: KeyValueStore;
  queryClient: QueryClient;
  persister: Persister;
  /** Re-reads the store and tells the router, so the gates move the moment the wipe is done. */
  flags: { refresh(): void };
  /** Drops the views and searches that were not sent yet. */
  stats: { clear(): void };
  /** Empties the image cache, memory and disk. */
  clearImages: () => Promise<void>;
  /** Deletes the pictures and files the person picked: the pickers and the photo resizer copy them into folders under the cache. */
  clearPickedFiles: () => Promise<void>;
  /** Takes the delivered notifications and the reminders still to come off the phone, and the badge off the icon. They name events. Errors are ignored. */
  clearNotifications: () => Promise<void>;
  /** Stops Sentry and PostHog. The next person on the phone has not agreed to anything. */
  stopTelemetry: () => void;
}

export interface LocalWipe {
  /**
   * Empties what this phone holds about the person. Runs from `session.onSignedOut`, before the keychain is emptied. Every step runs
   * whatever the steps before it did; the first failure is thrown at the end, and the session ends either way.
   */
  run(): Promise<void>;
  /** The next `run` also forgets that the welcome cards were seen, so the phone starts at Welcome as a new install does. */
  forgetWelcomeToo(): void;
}

/**
 * Everything local, in one place: the query cache (memory and the encrypted file), the small facts in MMKV, the image cache, the
 * files the person picked (the cache folders of the image picker, the document picker and the photo resizer), the delivered
 * notifications and the reminders to leave, the views and searches not sent yet, the place the phone was last at and the answers to the usage and location questions, so the next person on the
 * phone is asked too. The refresh token and the member id go with the session itself. An ordinary sign-out
 * keeps the welcome cards seen, since they teach the app and say nothing about the person. Deleting an account does not.
 */
export function createLocalWipe({
  prefs,
  queryClient,
  persister,
  flags,
  stats,
  clearImages,
  clearPickedFiles,
  clearNotifications,
  stopTelemetry,
}: LocalWipeParts): LocalWipe {
  let forgetWelcome = false;
  return {
    forgetWelcomeToo() {
      forgetWelcome = true;
    },
    async run() {
      const keepWelcome = welcomeSeen(prefs) && !forgetWelcome;
      forgetWelcome = false;
      const failures: unknown[] = [];
      const step = async (work: () => unknown) => {
        try {
          await work();
        } catch (error) {
          failures.push(error);
        }
      };
      await step(stopTelemetry);
      await step(() => stats.clear());
      await step(() => queryClient.clear());
      await step(() => persister.removeClient());
      await step(() => {
        prefs.clearAll();
        if (keepWelcome) prefs.set(PREF_KEYS.welcomeSeen, "1");
      });
      // After the member id is gone, so no lookup for them can start any more.
      await step(forgetPlace);
      await step(() => flags.refresh());
      await step(clearImages);
      await step(clearPickedFiles);
      await step(clearNotifications);
      if (failures.length > 0) throw failures[0];
    },
  };
}

/** The account is gone and every token with it: end the session on this phone only, and wipe the phone including the welcome cards. */
export async function endAfterDeletion(session: { endLocal(): Promise<void> }, wipe: LocalWipe): Promise<void> {
  wipe.forgetWelcomeToo();
  await session.endLocal();
}
