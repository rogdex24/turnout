import { withReferral } from "@turnout/contract/referral";
import { dismissBrowser, openBrowserAsync } from "expo-web-browser";
import { Linking } from "react-native";
import { safeWebUrl } from "../model/externalLink";

/**
 * Opens a web page over the app in the system's browser tab: Chrome Custom Tabs on Android, Safari View Controller on iOS. Not a web
 * view: UPI apps, Google sign-in and saved logins do not work in one (docs/technical/decisions.md). A phone with no such tab gets
 * its browser app. A link that is not http or https never leaves the app.
 *
 * Resolves when the tab closes on iOS and as soon as it opens on Android; false when nothing opened.
 */
export async function openInApp(url: string): Promise<boolean> {
  const safe = safeWebUrl(url);
  if (!safe) return false;
  const link = withReferral(safe);
  try {
    const { type } = await openBrowserAsync(link);
    // iOS, a second tap while the first page is still opening: this one was dropped.
    return type !== "locked";
  } catch {
    return Linking.openURL(link).then(
      () => true,
      () => false,
    );
  }
}

/**
 * Closes the page `openInApp` left over the app, so a tapped notification or link is not opened underneath it. iOS only: on Android
 * the tab is a task of its own and `dismissBrowser` returns nothing. It rejects when no page is open.
 */
export function closeInApp(): void {
  void dismissBrowser()?.catch(() => undefined);
}
