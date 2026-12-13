# Turnout mobile: store release schedule

Status: revised 2026-12-13 for the guide app on Google Play and the Apple App Store. The first draft (2026-10-27) planned a go-together release on 2026-12-18; P4 replaced that product, and none of its Play steps ran. This file holds the dated schedule and the closed test tester count. It never holds tester names, emails or phone numbers; the roster lives with the owner, outside the repo. The gate is `docs/technical/release-gate.md`.

## The Play rule

Quoted from https://support.google.com/googleplay/android-developer/answer/14151465:

> "At least 12 testers must be opted in to your closed test when you apply for production access, and they must have been opted in continuously for the preceding 14 days."

Consequences for the plan:
- The 14 days run per tester. A tester who opts out and back in restarts their own 14 days.
- Start the closed test with 15 or more testers (target 20), so a few drop-outs over the holidays do not break the 12.
- If the opted-in count falls below 13 at any point, recruit that day.
- Google answers a production access application after a review; plan a week.

## Schedule

All dates IST. "Latest" is the slack before the release date moves.

| Date | Step | Who | Latest |
|---|---|---|---|
| Mon 12-14 | Release-wave branches merged into `rewrite/guide-first`; full `bun run check` and `bun run e2e` in CI; the `going_alone` data map rows reconciled (gate item 1) | Lead | Tue 12-15 |
| Mon 12-14 | Lead decides gate items 19 (in-app review report), 21 (iOS push) and 22 (parked permissions); the code for each lands before the first store build | Lead | Wed 12-16 |
| Tue 12-15 | Owner confirms the Play developer account is verified and enrols in the Apple Developer Program (if an organisation, start the D-U-N-S request now) | Owner | Tue 12-15 |
| Tue 12-15 | Production host set up; the owner approves and creates the fresh production database (gate item 10); `GRIEVANCE_*`, `REVIEWER_*`, Litestream bucket; domain live with `/privacy`, `/terms`, `/delete-account` | Owner | Thu 12-17 |
| Wed 12-16 | `mobile-device.yml` on the merge commit; new store stories accepted as baselines (gate item 3) | Lead | Thu 12-17 |
| Wed 12-16 | First production AAB built with EAS and uploaded to internal testing; Play App Signing on; its SHA-256 to `APP_LINKS_ANDROID_SHA256`, its SHA-1 to the Maps key | Owner | Thu 12-17 |
| Thu 12-17 | Play: closed track with a Google Group, listing, content rating, target audience, Data safety, privacy and deletion URLs, App access note | Owner | Fri 12-18 |
| Fri 12-18 | Closed test starts with 15 or more testers opted in (target 20) | Owner | Mon 12-21 |
| Weekly from 12-18 | A new closed build or an EAS Update, with the fixes testers report | Lead | |
| Fri 12-18 | First iOS production build uploaded to TestFlight once the Apple account is active; check for an ITMS-91053 email (privacy manifest) | Owner | Wed 12-23 |
| Mon 12-21 | TestFlight internal testing on at least one iPhone; App Store Connect listing, privacy labels, age rating, export answers, App Review notes | Owner | Mon 12-28 |
| Fri 01-01 | 14 days complete for testers who opted in on 12-18 | | Mon 01-04 |
| Mon 01-04 | Apply for Play production access with 12 or more testers at 14 days | Owner | Wed 01-06 |
| Mon 01-04 | Submit the iOS build for App Review, manual release | Owner | Wed 01-06 |
| Thu 01-07 | App Review answer expected; one rejection round fits before 01-14 | Owner | Wed 01-13 |
| Mon 01-11 | Play production access granted (about a week after applying) | | Wed 01-13 |
| Fri 01-15 | Public release on both stores after the gate, 12:00 to 18:00 IST: Play at 20 percent, App Store phased release | Owner | |
| Fri 01-15 | Launch post and first reel go out (`docs/product/launch-kit.md`); host outreach messages sent over the first week | Owner | |

If the closed test starts on Mon 12-21, the 14 days end on Mon 01-04 and the release still fits on 01-15. Past that, it moves to Fri 01-22. Apple's review and Google's production review both slow around the year end; nothing in the plan needs either before 01-04.

## Checks before the first upload

- `targetSdkVersion` meets Play's rule: Android 16 (API 36) for new apps from 31 August 2026 (https://developer.android.com/google/play/requirements/target-sdk). Read the rule on the day of the upload.
- The Play App Signing SHA-1 is on the Maps key, or the map is blank on installs from Play (`docs/technical/plans/mobile-accounts.md`).
- The app link file uses the Play App Signing SHA-256, not the upload key's.

## App Store

What differs from Play:

- No closed test rule. TestFlight is optional, but run at least one internal TestFlight build on a real iPhone before submitting, because the iOS device run in CI is a simulator.
- App Review checks the app by hand. The guidelines that matter for Turnout, and where each is met, are in `apps/mobile/store/app-store/fields.md`: 2.1 (demo account, live server), 4.2 (more than a website or a link list), 5.1.1 (privacy policy in the app and the metadata, deletion in the app), 1.2 (user-generated content: filter, report, block, contact).
- The privacy manifest is checked on upload. Apple emails ITMS-91053 for a missing required-reason API; fix `PRIVACY_MANIFEST` in `apps/mobile/app.config.ts` and rebuild.
- Export compliance is answered by `ITSAppUsesNonExemptEncryption: false`; App Store Connect may still ask once.
- Release: choose manual release, then release in the Friday slot with phased release on (7 days to 100 percent; it can be paused).
- Availability: India only for the launch.
- Submit with `eas submit --platform ios --profile production` after adding an `ios` block to `submit.production` in `apps/mobile/eas.json` (the App Store Connect app id), or upload the build from the EAS dashboard.

## Tester roster

Count only. Update the numbers; do not add names.

| Date | Opted in | Opted in 14 days or more | Action |
|---|---|---|---|
| 2026-12-18 (planned start) | | | Need 15 or more |

Weekly check from 12-18: if "opted in" is below 13, recruit that day. On Mon 01-04, "opted in 14 days or more" must be 12 or more before applying.
