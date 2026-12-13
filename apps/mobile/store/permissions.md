# Permissions check

Checked 2026-12-13 against `apps/mobile/app.config.ts` for the guide app. Pinned by `config/appConfig.test.ts`.

## What the guide app uses

| Permission | Why | Asked by a screen |
| --- | --- | --- |
| `INTERNET` | Talk to the Turnout server | Not a runtime permission |
| `POST_NOTIFICATIONS` (Android 13+), notifications (iOS) | Reminders before a saved event, new dates from a followed host, review requests and host replies | Yes, on the You tab, Notifications ("Turn on notifications"). Optional |
| `VIBRATE` | Notification and tap feedback | Not a runtime permission |

## Declared but never asked for (parked go-together)

The config still carries two plugins from go-together. No screen in the guide app calls them (`grep` for `launchImageLibraryAsync`, `getCurrentPositionAsync` and `watchPositionAsync` in `apps/mobile/src` finds nothing outside tests), so the system prompt never appears. They still put entries in the built app:

| Entry | From | What it says today |
| --- | --- | --- |
| `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` (Android); `NSLocationWhenInUseUsageDescription` (iOS) | `expo-location` plugin | "Turnout shows how far you are from your group's cafe while your meet card is live. Your location stays on your phone." |
| `NSPhotoLibraryUsageDescription` (iOS) | `expo-image-picker` plugin | "Turnout uses the photo you choose as your profile picture, so your group can find you." |

Recommendation for the lead, before the first App Store build: remove the `expo-location` and `expo-image-picker` plugins and packages (and `expo-document-picker`, which nothing imports either) from the app, or at least the location one. A reviewer who reads "your group's cafe" in the Info.plist and finds no group may ask what it is for (App Review Guidelines 5.1.1(ii): a purpose string must say clearly how the data is used). It is a native change, so it needs a new development build; that is why this branch does not make it. If they stay, Play shows no declaration form for foreground location, and the Data safety form still answers "Location: not collected", which is true.

## Removed on purpose

`blockedPermissions` and plugin options in `app.config.ts`:

| Permission | Why it is gone |
| --- | --- |
| `CAMERA`, `RECORD_AUDIO` | The app takes no photo and records nothing. `expo-image-picker`, which added both, is no longer installed |
| `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES` | Libraries add them for Android 12 and older; the picker hands the app one file and needs no storage permission. This was wrong before this change: they were in the manifest |
| `SYSTEM_ALERT_WINDOW` | The Expo template adds it for the development overlay. Release builds (preview, production) block it. This was wrong before this change |
| Background location | `isAndroidBackgroundLocationEnabled: false`; nothing runs in the background |

The manifest also has `allowBackup="false"`, a data extraction rule that excludes everything from device transfer, and `usesCleartextTraffic="false"` in release builds. The `queries` block lists `com.whatsapp` and `com.whatsapp.w4b` so the app can tell whether WhatsApp is installed for the one-tap code.

## Merged manifest (owner step)

Gradle merges more entries from libraries at build time. Before the first upload:

1. Build the production AAB with EAS.
2. `bundletool dump manifest --bundle=app.aab | grep uses-permission`.
3. Compare with the tables above. Any permission not in them needs a reason, or a `blockedPermissions` line, before upload.
4. Check that Play Console's App content permissions page shows no declaration form.

## iOS notes

- `ITSAppUsesNonExemptEncryption` is `false` (`app-store/fields.md`, export compliance).
- The privacy manifest is `ios.privacyManifests` (`app-store/privacy-manifest.md`).
- Remote push on iOS is off in this build (`enableRemoteNotifications: false`, no `aps-environment`). See the release gate for turning it on.
- Universal Links use `applinks:<APP_LINKS_HOST>` in production only; the server's `apple-app-site-association` names the app from `APP_LINKS_IOS_APP_IDS`.
