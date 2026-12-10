import { getPendingResultAsync, type ImagePickerAsset } from "expo-image-picker";
import { type KeyValueStore, PREF_KEYS } from "./prefs";

/** The screen that opened the photo library: the profile photo, or a plan's ticket. */
export type PickOrigin = { screen: "profile" } | { screen: "ticket"; planId: string };

type PendingResult = Awaited<ReturnType<typeof getPendingResultAsync>>;

/** Noted just before the picker opens, cleared when it answers. A note still there at start means Android ended the app mid-pick. */
export function notePickOrigin(prefs: KeyValueStore, origin: PickOrigin): void {
  prefs.set(PREF_KEYS.pickOrigin, JSON.stringify(origin));
}

export function clearPickOrigin(prefs: KeyValueStore): void {
  prefs.remove(PREF_KEYS.pickOrigin);
}

export function pickOrigin(prefs: KeyValueStore): PickOrigin | null {
  const raw = prefs.getString(PREF_KEYS.pickOrigin);
  if (raw === undefined) return null;
  try {
    const value = JSON.parse(raw) as { screen?: unknown; planId?: unknown };
    if (value.screen === "profile") return { screen: "profile" };
    if (value.screen === "ticket" && typeof value.planId === "string" && value.planId !== "") {
      return { screen: "ticket", planId: value.planId };
    }
  } catch {
    // An unreadable note is treated as none.
  }
  return null;
}

const same = (a: PickOrigin, b: PickOrigin) =>
  a.screen === b.screen && (a.screen !== "ticket" || (b.screen === "ticket" && a.planId === b.planId));

/**
 * Android can destroy the app while the photo picker is open; the chosen picture then waits in expo-image-picker
 * (`getPendingResultAsync`). The screen that opened the picker asks for it once as it mounts. Any other screen gets null.
 */
export async function takePendingPick(
  prefs: KeyValueStore,
  origin: PickOrigin,
  getPending: () => Promise<PendingResult> = getPendingResultAsync,
): Promise<ImagePickerAsset | null> {
  const noted = pickOrigin(prefs);
  if (noted === null || !same(noted, origin)) return null;
  clearPickOrigin(prefs);
  const result = await getPending().catch(() => null);
  if (result === null || !("canceled" in result) || result.canceled) return null;
  return result.assets[0] ?? null;
}
