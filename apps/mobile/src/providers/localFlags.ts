import { acceptedNotice, type KeyValueStore, locationAnswer, PREF_KEYS, usageAnswer, welcomeSeen } from "../api/prefs";

export interface LocalFlagsSnapshot {
  welcomeSeen: boolean;
  acceptedNotice: string | null;
  /** Share usage data: the person's answer, or null while they have not been asked. */
  usageAnswer: boolean | null;
  /** The person said yes or no to using their location. */
  locationAsked: boolean;
}

/**
 * The facts that live on this phone and move the gates: the welcome cards were seen, which notice version was agreed to, the
 * answer to the usage question, and that the location one was asked. A store with a snapshot, so the router re-reads the gates the moment one changes
 * (`useSyncExternalStore`). An answer given before sign-in is still there after it: only sign-out empties the store.
 */
export interface LocalFlags {
  getSnapshot(): LocalFlagsSnapshot;
  subscribe(listener: () => void): () => void;
  markWelcomeSeen(): void;
  acceptNotice(version: string): void;
  answerLocation(use: boolean): void;
  /** The store was changed from outside (the wipe at sign-out, telemetry saving the usage answer): read it again and tell the router. */
  refresh(): void;
}

export function createLocalFlags(prefs: KeyValueStore): LocalFlags {
  const listeners = new Set<() => void>();
  const read = (): LocalFlagsSnapshot => ({
    welcomeSeen: welcomeSeen(prefs),
    acceptedNotice: acceptedNotice(prefs),
    usageAnswer: usageAnswer(prefs),
    locationAsked: locationAnswer(prefs) !== null,
  });
  let snapshot = read();

  function changed() {
    snapshot = read();
    for (const listener of listeners) listener();
  }

  return {
    getSnapshot: () => snapshot,
    subscribe(listener) {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    markWelcomeSeen() {
      prefs.set(PREF_KEYS.welcomeSeen, "1");
      changed();
    },
    acceptNotice(version) {
      prefs.set(PREF_KEYS.acceptedNotice, version);
      changed();
    },
    answerLocation(use) {
      prefs.set(PREF_KEYS.locationAnswer, use ? "1" : "0");
      changed();
    },
    refresh: changed,
  };
}
