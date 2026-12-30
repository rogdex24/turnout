# Permissions check

Checked 2026-12-24 against `apps/mobile/app.config.ts` for the guide app. Pinned by `config/appConfig.test.ts`.

## What the guide app uses

| Permission | Why | Asked by a screen |
| --- | --- | --- |
| `INTERNET` | Talk to the Turnout server | Not a runtime permission |
| `POST_NOTIFICATIONS` (Android 13+), notifications (iOS) | Reminders before a saved event, new dates from a followed host, review requests, host replies, and the time to leave that a person sets on an event | Yes, on the You tab, Notifications ("Turn on notifications"), and after "Remind me then" on an event. Optional |
| `ACCESS_COARSE_LOCATION`, `ACCESS_FINE_LOCATION` (Android), location while using the app (iOS) | "Near me" on Home, and to see which areas people use Turnout in | Yes, in onboarding after our own question, and later from Near me on Home or Location on the You tab. Optional |
| `VIBRATE` | Notification and tap feedback | Not a runtime permission |

The reminder to leave is scheduled by the phone with an inexact alarm. The app does not ask for `SCHEDULE_EXACT_ALARM` or `USE_EXACT_ALARM`, and "Add to calendar" opens a link, so it needs no calendar permission.

## Location

Added on 2026-12-23 through the `expo-location` plugin, which declares both Android permissions. A person can allow an approximate place only, and the app works with it. The app reads the place only while it is open. It has no background location on either platform, and the plugin options turn off every text for more than that.

- The app explains first, on a screen titled "See what's near you" with one button, "Continue". Continue brings up the phone's own question, which is where a person says no. After a no nothing is read or sent, and the app does not ask again by itself.
- iOS shows this text, `LOCATION_PURPOSE` in `app.config.ts`: "Turnout shows you events near you. It keeps the last place your phone gave, rounded to about 100 metres, to see which areas people use it in."
- What is stored, for how long and who sees it: `member_location` in `docs/technical/data-map.md`. The Data safety and App Privacy answers follow from it.
- `config/appConfig.test.ts` runs the plugin and fails if a build gets any location permission or text beyond these ("location is asked for while the app is open only, on both platforms, in every variant").

Play has a declaration form for background location only, so none is expected. Play's location policy still asks that the use is plain to the person and that the listing or the app explains it. The notice, the question and the text above do.

The phone's language, time zone, model and system version, which PostHog gets after a yes to usage data, need no permission (`expo-device`, `expo-localization`).

It is a native change, as are `@posthog/react-native-plugin`, `expo-device` and `expo-localization`, so the next development and store builds must be new builds.

## No photo or camera

The guide app declares no photo library or camera permission and no purpose string for one. `config/appConfig.test.ts` fails if one comes back ("the app asks for no photo library or camera"). A screen recording for PostHog is drawn from the app's own views and needs no permission.

## Removed on purpose

`blockedPermissions` and plugin options in `app.config.ts`:

| Permission | Why it is gone |
| --- | --- |
| `CAMERA`, `RECORD_AUDIO` | The app takes no photo and records no sound. `expo-image-picker`, which added both, is no longer installed |
| `READ_EXTERNAL_STORAGE`, `WRITE_EXTERNAL_STORAGE`, `READ_MEDIA_IMAGES` | Libraries add them for Android 12 and older; the picker hands the app one file and needs no storage permission. This was wrong before this change: they were in the manifest |
| `SYSTEM_ALERT_WINDOW` | The Expo template adds it for the development overlay. Release builds (preview, production) block it. This was wrong before this change |
| `ACCESS_BACKGROUND_LOCATION`, `FOREGROUND_SERVICE_LOCATION`, iOS "Always" location | Turned off in the `expo-location` options. Nothing in the app needs a place while it is closed |

The manifest also has `allowBackup="false"`, a data extraction rule that excludes everything from device transfer, and `usesCleartextTraffic="false"` in release builds. The `queries` block lists `com.whatsapp` and `com.whatsapp.w4b` so the app can tell whether WhatsApp is installed for the one-tap code. `expo-web-browser` adds the Custom Tabs service to it, to find a browser that can open a booking page over the app, and one activity that is not exported. It adds no permission.

## Merged manifest (owner step)

Gradle merges more entries from libraries at build time. Before the first upload:

1. Build the production AAB with EAS.
2. `bundletool dump manifest --bundle=app.aab | grep uses-permission`.
3. Compare with the tables above. Any permission not in them needs a reason, or a `blockedPermissions` line, before upload.
4. Check that Play Console's App content permissions page shows no declaration form. A form for background location there means a library added that permission.

## iOS notes

- The location screen has one button, "Continue", and no way past the phone's own question. Apple asks for exactly that on a screen shown before a system question, and that the button is never worded "Allow" (https://developer.apple.com/design/human-interface-guidelines/privacy). Developers report rejections under Guideline 5.1.1(iv) for a "Not now" there, so do not add one there. `src/screens/question/QuestionScreens.test.tsx` fails if a second button appears. When the phone answered already, for the person who used it before, no system question follows, and only then the screen has "Not now" too.
- `ITSAppUsesNonExemptEncryption` is `false` (`app-store/fields.md`, export compliance).
- The privacy manifest is `ios.privacyManifests` (`app-store/privacy-manifest.md`).
- Remote push on iOS is off in this build (`enableRemoteNotifications: false`, no `aps-environment`). See the release gate for turning it on.
- Universal Links use `applinks:<APP_LINKS_HOST>` in production only; the server's `apple-app-site-association` names the app from `APP_LINKS_IOS_APP_IDS`.
