# Permissions check

Checked 2026-12-13 against `apps/mobile/app.config.ts` for the guide app. Pinned by `config/appConfig.test.ts`.

## What the guide app uses

| Permission | Why | Asked by a screen |
| --- | --- | --- |
| `INTERNET` | Talk to the Turnout server | Not a runtime permission |
| `POST_NOTIFICATIONS` (Android 13+), notifications (iOS) | Reminders before a saved event, new dates from a followed host, review requests and host replies | Yes, on the You tab, Notifications ("Turn on notifications"). Optional |
| `VIBRATE` | Notification and tap feedback | Not a runtime permission |

## No location, photo or camera

The guide app declares no location, photo library or camera permission and no purpose string for one. The go-together leftovers were removed on 2026-12-13: the `expo-location` plugin and package (it put `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` and a "group's cafe" `NSLocationWhenInUseUsageDescription` in the build) and the `expo-document-picker` package. `expo-image-picker` was already gone. `config/appConfig.test.ts` fails if a location, photo or camera plugin, purpose string or Android permission comes back. It is a native change, so the next development and store builds must be new builds.

## Removed on purpose

`blockedPermissions` and plugin options in `app.config.ts`:

| Permission | Why it is gone |
| --- | --- |
| `CAMERA`, `RECORD_AUDIO` | The app takes no photo and records nothing. `expo-image-picker`, which added both, is no longer installed |
| `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES` | Libraries add them for Android 12 and older; the picker hands the app one file and needs no storage permission. This was wrong before this change: they were in the manifest |
| `SYSTEM_ALERT_WINDOW` | The Expo template adds it for the development overlay. Release builds (preview, production) block it. This was wrong before this change |
| `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION`, background location | `expo-location` is no longer installed |

The manifest also has `allowBackup="false"`, a data extraction rule that excludes everything from device transfer, and `usesCleartextTraffic="false"` in release builds. The `queries` block lists `com.whatsapp` and `com.whatsapp.w4b` so the app can tell whether WhatsApp is installed for the one-tap code. `expo-web-browser` adds the Custom Tabs service to it, to find a browser that can open a booking page over the app, and one activity that is not exported. It adds no permission.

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
