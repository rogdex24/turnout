import { compareVersions } from "@turnout/contract/app/config";

const VERSION = /^\d+\.\d+\.\d+$/;

/**
 * True only when both versions are known and the installed one is older than the server's minimum. A missing or malformed value
 * (no config yet, offline, a build without a native version) never blocks.
 */
export function updateRequired(installed: string | null | undefined, minimum: string | null | undefined): boolean {
  if (!installed || !minimum || !VERSION.test(installed) || !VERSION.test(minimum)) return false;
  return compareVersions(installed, minimum) < 0;
}

/** The app's store page, or null where there is none yet: iOS has no App Store listing until the Apple account exists. */
export function storeLink(os: string, appId: string | null | undefined): string | null {
  if (os !== "android" || !appId) return null;
  return `https://play.google.com/store/apps/details?id=${encodeURIComponent(appId)}`;
}
