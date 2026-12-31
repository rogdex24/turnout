import path from "node:path";
import { colors } from "@turnout/design-tokens/tokens";
import type { ConfigContext, ExpoConfig } from "expo/config";
import { androidIntentFilters, resolveLinkHost } from "./config/appLinks.ts";
import { FONT_FAMILIES } from "./config/fonts.ts";
import { withNoDataExtraction } from "./config/noDataExtraction.ts";
import { withNoMessagingAutoInit } from "./config/noMessagingAutoInit.ts";
import { assertReleaseEnv, parseVariant, resolveApiUrls, resolveMapsKey, VARIANT_CONFIG } from "./config/variants.ts";

/**
 * The iOS privacy manifest. Each reason is the one a library in the app declares in its own PrivacyInfo.xcprivacy: expo-constants,
 * expo-notifications, expo-system-ui, expo-eas-client, React Native and Sentry (UserDefaults CA92.1); React Native, Folly, glog, boost,
 * expo-application, react-native-maps and Sentry (FileTimestamp C617.1); expo-file-system (FileTimestamp 0A2A.1 and 3B52.1, DiskSpace
 * E174.1 and 85F4.1); React Native, boost and Sentry (SystemBootTime 35F9.1). No tracking and no tracking domains.
 */
export const PRIVACY_MANIFEST = {
  NSPrivacyTracking: false,
  NSPrivacyTrackingDomains: [],
  NSPrivacyAccessedAPITypes: [
    { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryUserDefaults", NSPrivacyAccessedAPITypeReasons: ["CA92.1"] },
    {
      NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryFileTimestamp",
      NSPrivacyAccessedAPITypeReasons: ["C617.1", "0A2A.1", "3B52.1"],
    },
    { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategoryDiskSpace", NSPrivacyAccessedAPITypeReasons: ["E174.1", "85F4.1"] },
    { NSPrivacyAccessedAPIType: "NSPrivacyAccessedAPICategorySystemBootTime", NSPrivacyAccessedAPITypeReasons: ["35F9.1"] },
  ],
};

/** iOS shows this under its own location question. It says what the notice says. */
export const LOCATION_PURPOSE =
  "Turnout shows you events near you. It keeps the last place your phone gave, rounded to about 100 metres, to see which areas people use it in.";

/** Font paths relative to the app folder, so the EAS fingerprint does not depend on where the repo is checked out. */
const fontPath = (pkg: string, file: string) => path.relative(__dirname, require.resolve(`${pkg}/${file}`));

/**
 * One config, four variants (APP_VARIANT: development, e2e, preview, production). Each has its own bundle id, so they install side by
 * side. Secrets never live in this file: the Maps key comes from the EAS variable GOOGLE_MAPS_ANDROID_API_KEY or from the git-ignored
 * apps/mobile/.env.local, and the config throws when a release variant has none.
 */
export default ({ config }: ConfigContext): ExpoConfig => {
  const env = process.env;
  const variant = parseVariant(env.APP_VARIANT);
  const v = VARIANT_CONFIG[variant];
  assertReleaseEnv(variant, env);
  const apiUrl = resolveApiUrls(variant, env);
  const mapsKey = resolveMapsKey(variant, env);
  // App links belong to the production package that assetlinks.json names, so the other variants never claim the host.
  const linkHost = variant === "production" ? resolveLinkHost(env) : null;
  const intentFilters = androidIntentFilters(linkHost);

  // EAS fills this in `eas init`. Without it the app builds and runs, it just cannot fetch updates.
  const easProjectId = env.EAS_PROJECT_ID;
  // The Sentry plugin uploads source maps, so it is added only when the build has an organisation and project to upload to.
  const sentry =
    env.SENTRY_ORG && env.SENTRY_PROJECT
      ? [["@sentry/react-native/expo", { organization: env.SENTRY_ORG, project: env.SENTRY_PROJECT }]]
      : [];

  return {
    ...config,
    name: v.name,
    slug: v.slug,
    version: "0.2.0",
    scheme: v.scheme,
    orientation: "portrait",
    userInterfaceStyle: "dark",
    // Drawn by scripts/build-icons.ts from the mark's shape and the DESIGN.md colors.
    icon: "./assets/icon.png",
    runtimeVersion: { policy: "fingerprint" },
    updates: easProjectId ? { url: `https://u.expo.dev/${easProjectId}`, checkAutomatically: "ON_LOAD" } : { enabled: false },
    ios: {
      bundleIdentifier: v.bundleId,
      supportsTablet: false,
      icon: { light: "./assets/icon.png", dark: "./assets/icon-dark.png", tinted: "./assets/icon-tinted.png" },
      // HTTPS through the system, the Keychain and an AES cache key for a local file only (store/app-store/fields.md, export compliance).
      infoPlist: {
        ITSAppUsesNonExemptEncryption: false,
        // PostHog's native part hooks notification taps at launch, before anyone has agreed to anything, unless this says no.
        "com.posthog.posthog.CAPTURE_PUSH_NOTIFICATION_OPENED": false,
      },
      // Apple does not read the PrivacyInfo files inside static pods, so the app's manifest repeats the required-reason APIs its libraries
      // declare (https://docs.expo.dev/guides/apple-privacy/). The list and where each entry comes from: store/app-store/privacy-manifest.md.
      privacyManifests: PRIVACY_MANIFEST,
      // Universal Links for the same host and variant as the Android filters. The server's apple-app-site-association names the app
      // from APP_LINKS_IOS_APP_IDS (team id and bundle id), so nothing secret is here.
      ...(linkHost ? { associatedDomains: [`applinks:${linkHost}`] } : {}),
    },
    android: {
      package: v.bundleId,
      adaptiveIcon: {
        foregroundImage: "./assets/adaptive-foreground.png",
        backgroundImage: "./assets/adaptive-background.png",
        monochromeImage: "./assets/adaptive-monochrome.png",
      },
      // Nothing on the phone should be restored onto another one (withNoDataExtraction below covers the device transfer): the cache key lives in the keystore and cannot follow it, so a
      // restored cache file would be noise, and the small facts in prefs (whose cache this is) should not follow either.
      allowBackup: false,
      // Off on purpose: react-native-screens 4 does not take the predictive back callback, so with it on a back gesture leaves the app
      // instead of popping the stack (expo/expo#39092, closed as fixed only in react-native-screens 5). Turn it on with that upgrade.
      predictiveBackGestureEnabled: false,
      // The photo and the ticket come from system pickers, which hand over one file with no storage permission. The libraries add the old
      // shared storage permissions up to Android 12 anyway, so they are removed: the app never reads or writes shared storage.
      // expo-screen-capture adds READ_MEDIA_IMAGES for a screenshot listener the app does not use; it only blocks capture.
      // The Expo template also asks to draw over other apps, which only the development overlay needs, so release builds drop it.
      blockedPermissions: [
        "android.permission.READ_EXTERNAL_STORAGE",
        "android.permission.WRITE_EXTERNAL_STORAGE",
        "android.permission.READ_MEDIA_IMAGES",
        ...(variant === "preview" || variant === "production" ? ["android.permission.SYSTEM_ALERT_WINDOW"] : []),
      ],
      ...(intentFilters.length > 0 ? { intentFilters } : {}),
      ...(env.GOOGLE_SERVICES_JSON ? { googleServicesFile: env.GOOGLE_SERVICES_JSON } : {}),
      ...(mapsKey ? { config: { googleMaps: { apiKey: mapsKey } } } : {}),
    },
    plugins: [
      ["expo-router", { origin: false }],
      // The mark on the stage in both themes; the app's own opening (screens/boot/Opening.tsx) takes over from this exact frame.
      ["expo-splash-screen", { backgroundColor: colors.light.stage, image: "./assets/splash.png", imageWidth: 200 }],
      [
        "expo-font",
        {
          android: {
            fonts: FONT_FAMILIES.map((family) => ({
              fontFamily: family.fontFamily,
              fontDefinitions: family.faces.map((face) => ({ path: fontPath(family.pkg, face.file), weight: face.weight })),
            })),
          },
          ios: { fonts: FONT_FAMILIES.flatMap((family) => family.faces.map((face) => fontPath(family.pkg, face.file))) },
        },
      ],
      "expo-secure-store",
      // allowBackup above stops cloud backup only; this also stops the device-to-device transfer from Android 12.
      withNoDataExtraction,
      "expo-image",
      // Android pushes arrive on `plans` unless the sender names another channel (the app makes `plans`, `show-day` and `thread`). iOS has no
      // remote push until an Apple account exists (GET /config push.ios is false), so the aps-environment entitlement is left out.
      [
        "expo-notifications",
        { icon: "./assets/notification.png", color: colors.light.signal, defaultChannel: "plans", enableRemoteNotifications: false },
      ],
      withNoMessagingAutoInit,
      // Only while the app is open. Every text the plugin would add for more than that (always, motion, full accuracy) is turned off.
      [
        "expo-location",
        {
          locationWhenInUsePermission: LOCATION_PURPOSE,
          locationAlwaysPermission: false,
          locationAlwaysAndWhenInUsePermission: false,
          locationFullAccuracyPermission: false,
          motionUsagePermission: false,
          isIosBackgroundLocationEnabled: false,
          isAndroidBackgroundLocationEnabled: false,
        },
      ],
      // The WhatsApp one-tap code: the activity WhatsApp launches and the <queries> for both WhatsApp apps. Android only.
      "./modules/whatsapp-otp/app.plugin.js",
      [
        "expo-build-properties",
        {
          android: { minSdkVersion: 24, usesCleartextTraffic: variant === "development" || variant === "e2e" },
          ios: { deploymentTarget: "16.4" },
        },
      ],
      ...sentry,
    ] as NonNullable<ExpoConfig["plugins"]>,
    experiments: { typedRoutes: true, reactCompiler: true },
    extra: {
      variant,
      apiUrl,
      storybook: v.storybook,
      hasMapsKey: Boolean(mapsKey),
      ...(linkHost ? { linkHost } : {}),
      ...(easProjectId ? { eas: { projectId: easProjectId } } : {}),
    },
  };
};
