# iOS privacy manifest

`ios.privacyManifests` in `apps/mobile/app.config.ts` (`PRIVACY_MANIFEST`) becomes the app's `PrivacyInfo.xcprivacy` at `expo prebuild`. Apple rejects an upload that uses a required-reason API without a declared reason (https://developer.apple.com/documentation/bundleresources/describing-use-of-required-reason-api). Apple does not always read the PrivacyInfo files inside static CocoaPods, so Expo's guidance is to repeat the libraries' reasons in the app's own manifest (https://docs.expo.dev/guides/apple-privacy/).

`config/appConfig.test.ts` reads every `PrivacyInfo.xcprivacy` shipped under `node_modules/expo-*/ios` and `node_modules/react-native*` and fails when the app's manifest misses a category and reason pair. The iOS SDKs of Sentry and PostHog ship their manifests in the `Sentry` and `PostHog` pods, not in `node_modules`, so they are checked by hand below.

| Category | Reasons | Declared by |
| --- | --- | --- |
| `NSPrivacyAccessedAPICategoryUserDefaults` | `CA92.1` (the app's own defaults) | expo-constants, expo-localization, expo-notifications, expo-system-ui, expo-eas-client, React Native, Sentry, PostHog |
| `NSPrivacyAccessedAPICategoryFileTimestamp` | `C617.1` (files in the app container), `0A2A.1` and `3B52.1` (expo-file-system: files the app or the user picked) | React Native, RCT-Folly, glog, boost, expo-application, react-native-maps, Sentry, PostHog, expo-file-system |
| `NSPrivacyAccessedAPICategoryDiskSpace` | `E174.1` (check space before writing), `85F4.1` (show free space) | expo-file-system |
| `NSPrivacyAccessedAPICategorySystemBootTime` | `35F9.1` (time between events in the app) | React Native timing, boost, expo-device, Sentry (https://github.com/getsentry/sentry-cocoa/blob/main/Sources/Resources/PrivacyInfo.xcprivacy), PostHog (https://github.com/PostHog/posthog-ios/blob/main/PostHog/Resources/PrivacyInfo.xcprivacy, read 2026-12-24) |

`NSPrivacyTracking` is `false` and `NSPrivacyTrackingDomains` is empty: nothing in the app tracks across apps or websites.

`NSPrivacyCollectedDataTypes` is not set. Expo's config can carry it, but the App Store label is entered by hand from `privacy-labels.md`, and one list is easier to keep right than two. Xcode's privacy report will show PostHog's own entries, Product Interaction and Other Usage Data, as "not linked". The label says "linked", because the app gives PostHog the member id.

Location needs no entry here: it is not a required-reason API, and its text is `NSLocationWhenInUseUsageDescription` (`../permissions.md`).

Left out on purpose: the Google Maps SDK's `1C8F.1` (UserDefaults in an app group). react-native-maps uses Apple Maps on iOS in this app, so the Google Maps pod is not linked.

## Owner check after the first iOS build

1. Run an EAS production build for iOS and upload it to TestFlight.
2. Apple emails "ITMS-91053: Missing API declaration" if a reason is missing. Add the category and reason from the email to `PRIVACY_MANIFEST`, run the app config test, and rebuild.
3. In Xcode (Product, Archive, Generate Privacy Report) the report should list the same four categories.
