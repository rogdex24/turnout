import { router } from "expo-router";
import { useEffect } from "react";
import { pickOrigin } from "../api/pendingPick";
import { useDeps } from "./AppProviders";

/**
 * Android ended the app while the photo library was open: the app starts on Home, so this opens the screen that asked for the picture,
 * which then takes it (`takePendingPick`). The onboarding profile step needs nothing: the router lands there by itself.
 */
export function useReturnToPick(): void {
  const { prefs } = useDeps();
  useEffect(() => {
    const origin = pickOrigin(prefs);
    if (origin?.screen === "ticket") router.push({ pathname: "/plans/[planId]/ticket", params: { planId: origin.planId } });
    else if (origin?.screen === "profile") router.push("/settings/profile");
  }, [prefs]);
}
