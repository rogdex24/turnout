import Constants from "expo-constants";
import { Platform } from "react-native";

/** The build variant app.config.ts put in `extra.variant`: development, e2e, preview or production. */
export function appVariant(): string {
  const variant = Constants.expoConfig?.extra?.variant;
  return typeof variant === "string" ? variant : "production";
}

/** The variant exactly as the config set it, or undefined where there is none (a test run, Storybook). */
export function configuredVariant(): string | undefined {
  const variant = Constants.expoConfig?.extra?.variant;
  return typeof variant === "string" ? variant : undefined;
}

/**
 * Every build takes a full +1 555-01xx seed number: staging's allowlist holds the seed members, and the store reviewer signs in to the
 * production build with REVIEWER_PHONE, which the server requires in that range. The range is fiction, so no real person types one, and
 * the server still refuses any number it does not allow.
 */
export function allowSeedNumbers(_variant: string = appVariant()): boolean {
  return true;
}

/**
 * The real map needs a Maps key on Android (iOS draws Apple Maps, which needs none). A build without a key, and the e2e build, which
 * never has one, shows the static map card.
 */
export function showsRealMap(
  platform: string = Platform.OS,
  variant: string = appVariant(),
  hasKey: boolean = Constants.expoConfig?.extra?.hasMapsKey === true,
): boolean {
  if (variant === "e2e") return false;
  return platform === "ios" || hasKey;
}
