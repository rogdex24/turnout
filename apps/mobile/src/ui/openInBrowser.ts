import { withReferral } from "@turnout/contract/referral";
import { Linking } from "react-native";
import { safeWebUrl } from "@/model/externalLink";

/**
 * Hands a web address to the browser. A link that is not http or https never leaves the app, and then this answers false.
 * `referral` marks the link as coming from Turnout: for a page the host reads the visits of (booking, their own site), not Instagram.
 */
export function openInBrowser(url: string, { referral = false } = {}): boolean {
  const safe = safeWebUrl(url);
  if (safe === null) return false;
  void Linking.openURL(referral ? withReferral(safe) : safe).catch(() => undefined);
  return true;
}
