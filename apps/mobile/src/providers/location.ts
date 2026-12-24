import { useEffect } from "react";
import { AppState } from "react-native";
import { telemetry } from "@/analytics";
import { findPlace, type LocationNative, locationAllowed, sameMember, syncLocation, USEFUL_ACCURACY_M } from "../api/location";
import { type KeyValueStore, locationAnswer } from "../api/prefs";
import type { NearPlace } from "../model/homeFilters";
import { useDeps } from "./AppProviders";
import type { AppDeps } from "./deps";

type Parts = Pick<AppDeps, "api" | "prefs" | "localFlags">;

/** `refused` is a no the person gave just now. `blocked` is one from before that only the phone's settings can change. */
export type LocationAsk = "granted" | "refused" | "blocked";

/** Whether a tap still means yes after a wait: the same person is signed in, and they have not said no since. */
function meansYes(prefs: KeyValueStore): () => boolean {
  const same = sameMember(prefs);
  const before = locationAnswer(prefs);
  return () => same() && (before === false || locationAnswer(prefs) !== false);
}

/** Shows the phone's own question. The caller has just read that it will come. */
export async function askPhone({ prefs, localFlags }: Omit<Parts, "api">, native: LocationNative): Promise<LocationAsk> {
  const yes = meansYes(prefs);
  try {
    const allowed = (await native.requestPermission()).status === "granted";
    if (!yes()) return "refused";
    telemetry(prefs).track("location_answered", { allowed });
    return allowed ? "granted" : "refused";
  } finally {
    // Last, because this moves the onboarding screen on, and it must wait for the system's question to close.
    if (yes()) localFlags.answerLocation(true);
  }
}

/** The person asked us to use their location, which is their yes: shows the system's question when the phone still has to be asked. */
export async function askForLocation(parts: Omit<Parts, "api">, native: LocationNative): Promise<LocationAsk> {
  const yes = meansYes(parts.prefs);
  try {
    const { status, canAskAgain } = await native.permission();
    if (!yes()) return "refused";
    if (status === "granted") return "granted";
    return canAskAgain ? await askPhone(parts, native) : "blocked";
  } finally {
    if (yes()) parts.localFlags.answerLocation(true);
  }
}

let queue: Promise<void> = Promise.resolve();

/** Brings the server and telemetry up to date with where the phone is and what the person allows. One at a time; a failure is silent and the next try is at the next start or return. */
export function shareLocation({ api, prefs }: Omit<Parts, "localFlags">, native: LocationNative): Promise<void> {
  queue = queue
    .then(() => syncLocation({ api, prefs, native }))
    .then((area) => {
      if (area !== null) telemetry(prefs).setArea(area);
    })
    .catch(() => undefined);
  return queue;
}

/** `off` is the phone's own location switch, and `not_found` a phone that cannot say where it is. */
export type NearMe = { kind: "found"; near: NearPlace } | { kind: "off" | "not_found" | Exclude<LocationAsk, "granted"> };

/** `blocked` when the yes or the permission was taken back while the phone looked. */
async function nearPlace(prefs: KeyValueStore, native: LocationNative): Promise<NearMe> {
  const place = await findPlace(native);
  if (place === null) return { kind: "not_found" };
  if (!(await locationAllowed(prefs, native).catch(() => false))) return { kind: "blocked" };
  const { lat, lng, accuracyM } = place;
  return { kind: "found", near: { lat, lng, exact: accuracyM !== null && accuracyM <= USEFUL_ACCURACY_M } };
}

/** Where the person is, for a tap on Near me: asks for their location when it has to. Never throws. */
export async function findNearMe(parts: Parts, native: LocationNative): Promise<NearMe> {
  const same = sameMember(parts.prefs);
  try {
    // Before the question: iOS reads as blocked while the switch is off, and this app's settings page could not turn it on.
    if (!(await native.enabled())) return { kind: "off" };
    if (!same()) return { kind: "not_found" };
    const asked = await askForLocation(parts, native);
    if (!same()) return { kind: "not_found" };
    if (asked !== "granted") return { kind: asked };
    const found = await nearPlace(parts.prefs, native);
    // Taken back just now: they know, so this is not the `blocked` that opens the phone's settings.
    if (found.kind !== "found" || !same()) return { kind: "not_found" };
    void shareLocation(parts, native);
    return found;
  } catch {
    return { kind: "not_found" };
  }
}

/**
 * Where the person is now, for a Near me that is on already. Never asks. `blocked` when we may not read the place any more: the phone
 * does not allow it, cannot say whether it does, or the person signed out. Never throws.
 */
export async function findNearMeAgain({ prefs }: Pick<Parts, "prefs">, native: LocationNative): Promise<NearMe> {
  const same = sameMember(prefs);
  const allowed = await locationAllowed(prefs, native).catch(() => false);
  if (!allowed || !same()) return { kind: "blocked" };
  const found = await nearPlace(prefs, native);
  return same() ? found : { kind: "blocked" };
}

/** Shares the place when the app opens and each time the person comes back to it. Never asks. */
export function useLocationSharing(native: LocationNative): void {
  const { api, prefs } = useDeps();
  useEffect(() => {
    const share = () => void shareLocation({ api, prefs }, native);
    share();
    const subscription = AppState.addEventListener("change", (state) => state === "active" && share());
    return () => subscription.remove();
  }, [api, prefs, native]);
}
