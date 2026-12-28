import Constants from "expo-constants";
import { type LinkContext, normalizeLinkHost, resolveSystemPath } from "@/model/linking";
import { closeInApp } from "./browser";
import { holdIfGated } from "./pendingLink";
import { appVariant } from "./variant";

/** The build's `go.<host>` for app links, or null when the build has none. */
export function appLinkHost(): string | null {
  const extra = Constants.expoConfig?.extra;
  return normalizeLinkHost(typeof extra?.linkHost === "string" ? extra.linkHost : undefined);
}

function context(): LinkContext {
  return {
    linkHost: appLinkHost(),
    scheme: String(Constants.expoConfig?.scheme ?? ""),
    devClient: __DEV__,
    pushHook: appVariant() === "e2e",
  };
}

/**
 * Every link the system opens (an https link on the link host, or the app's own scheme) comes through here before the router sees it.
 * Only an event, an edition of picks or a place is allowed; anything else opens Home. One opened before onboarding is done waits in `pendingLink`. https://docs.expo.dev/router/advanced/native-intent/
 */
export function redirectSystemPath({ path, initial }: { path: string; initial: boolean }): string {
  if (!initial) closeInApp();
  return holdIfGated(resolveSystemPath(path, context()));
}
