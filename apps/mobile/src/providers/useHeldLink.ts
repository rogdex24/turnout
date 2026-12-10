import { type Href, router } from "expo-router";
import { useEffect, useRef } from "react";
import { forgetPendingLink, setAppOpen, takeLinkAfterOnboarding } from "../api/pendingLink";
import type { OnboardingStep } from "../model/gates";

/** The root layout tells the held link whether the app proper is open, and drops it when the account changes. */
export function useLinkGate(step: OnboardingStep | null, userId: string | null): void {
  const lastUser = useRef(userId);
  useEffect(() => {
    if (lastUser.current !== null && lastUser.current !== userId) forgetPendingLink();
    lastUser.current = userId;
  }, [userId]);
  useEffect(() => {
    if (step !== null) setAppOpen(step === "done");
  }, [step]);
}

/** `(app)` opens an event link that arrived during onboarding, over Home so back returns there. */
export function useOpenHeldLink(): void {
  useEffect(() => {
    const link = takeLinkAfterOnboarding();
    if (link !== null) router.push(link as Href);
  }, []);
}
