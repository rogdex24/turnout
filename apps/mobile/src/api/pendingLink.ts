/**
 * An event, picks or place link opened while onboarding is on screen. The protected stack sends the person to their onboarding step and drops the link,
 * so it waits here, in memory, until `(app)` opens. Only `/event/...`, `/picks/...` and `/places/...` routes that `resolveSystemPath` already checked are kept.
 */
let pending: string | null = null;
let appOpen = false;
let onboardingShown = false;

/** Called with every route the native intent resolved. Keeps an event, picks or place route while the app proper is closed. */
export function holdIfGated(route: string): string {
  if (!appOpen && /^\/(?:event|picks|places)\//.test(route)) pending = route;
  return route;
}

/** The root layout says whether `(app)` is open once it knows the step. */
export function setAppOpen(open: boolean): void {
  appOpen = open;
  if (!open) onboardingShown = true;
}

/** A link is waiting for `(app)`, so nothing should play before its page. */
export const linkIsHeld = (): boolean => pending !== null;

/**
 * The held link, once, for `(app)` as it opens. A cold start straight into the app returns null: the router opened that link itself,
 * since no onboarding screen stood in the way.
 */
export function takeLinkAfterOnboarding(): string | null {
  const link = onboardingShown ? pending : null;
  pending = null;
  return link;
}

/** A different account is on the phone: a link held for the last one is dropped. */
export function forgetPendingLink(): void {
  pending = null;
}
