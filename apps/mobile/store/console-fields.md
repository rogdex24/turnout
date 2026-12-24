# Play Console fields

What goes into each Play Console field that is not the listing text, and what the owner still has to fill in. Anything in angle brackets is a placeholder. Nothing here is a secret. The reviewer sign-in values are held in the owner's password manager and pasted into Play Console only.

## Links

| Field | Value | State |
| --- | --- | --- |
| Privacy policy URL | `https://<domain>/privacy` | The server serves `/privacy` (`src/web/site/Privacy.tsx`, `test/privacyPage.test.ts`). Owner step: replace `<domain>` once production is deployed and check the page loads there. |
| Account deletion URL (Data safety, "Delete account URL") | `https://<domain>/delete-account` | Built (`src/web/site/DeleteAccount.tsx`, `test/deleteAccountPage.test.ts`). It gives the in-app steps (the You tab, Delete account, a code on WhatsApp), the lists of what is deleted and what is kept (the app's own lists, from `@turnout/contract/app/deletion`) and the grievance contact for someone who cannot open the app. A request sent there is handled by the operator within the 7 days the page promises: confirm the number is the person's, find the account on the admin Accounts page and use Erase on request (never Ban, which blocks the number; see `docs/technical/runbook.md`). |
| Terms of use (listed in the full description and the app) | `https://<domain>/terms` | Built (`src/web/site/Terms.tsx`, `test/termsPage.test.ts`). Play has no terms field; the app shows the same text on the You tab. |
| Website | `https://<domain>` | Placeholder. |
| Support email | `<support email>` | Use the same address as `GRIEVANCE_EMAIL`, which `GET /config` returns. |

## Reviewer access note (Play "App access")

The app needs a sign-in, so Play asks for working credentials (https://support.google.com/googleplay/android-developer/answer/15748846). The note below is what goes in the field. The two placeholders are filled from the owner's password manager.

```text
Turnout needs a phone number and a 6-digit code to sign in. Use this test account.

Phone number: <REVIEWER_PHONE> (type it in full, starting with +1)
Sign-in code: <REVIEWER_OTP> (this number always accepts this code; no WhatsApp message is sent)

The app asks two questions on the way in: before the phone number, whether to share usage data, and after the code, whether to use your location. You can say no to both: "Not now" on the first, and the phone's own question on the second. The app works the same.

What to try:
1. The Events tab lists community events in Hyderabad. Tap the search box to look one up by name, host or area. Open one to see what happens when you arrive alone, the price and the host.
2. Tap Save. The event appears on the Saved tab and you get a reminder before it starts.
3. Say you are going alone on the event page. The event shows how many people are going alone through Turnout once two or more are. You can also choose to let the host's team see your first name before the event.
4. Open the host to follow them. The Reels tab plays the hosts' Instagram reels.
5. The account has one past event marked as attended: open it from Saved and write a review.
6. The You tab has the privacy notice, the terms of use, the grievance officer, the usage data switch, Location and Delete account.

No permission is needed. Notifications and location are optional. "Near me" on the Events tab lists events within 5 km of the phone, so outside Hyderabad it is empty. Location is used only while the app is open. Booking opens the host's own page in the phone's browser tab. When a host has no page, "I'm coming" puts you on a list and asks if the host may have your name and number; you can say no and still be on it. Turnout takes no payment.
```

Owner steps for this to be true (the "reviewer login" item in `docs/technical/release-gate.md`):

1. On production, set `REVIEWER_PHONE` (a `+1 <area> 555-01xx` number; the server refuses anything else), `REVIEWER_OTP` (6 digits) and `REVIEWER_UNTIL` (a date just past the review window) through the host's environment (`docs/technical/deploy.md`). Never put the values in the repo. The login is refused after `REVIEWER_UNTIL`, so renew it before each review.
2. Sign in once with the reviewer number on a clean install of the production build, give the account the first name "Reviewer", and save one event.
3. In the admin, make sure there are at least three listed events in the coming week, one of them with a host that has a reel, and one past event the reviewer account has marked "I went" (mark it from the app before the event ends, or pick an event that ended within the review window).
4. Re-check all of it on the day of the submit, and again after any server reset.

The production app accepts the 555-01xx number because `allowSeedNumbers` is on in every build (`apps/mobile/src/api/variant.ts`). Before 2026-12-13 it was off in release builds, which would have left the reviewer at "Enter a valid number".

## Content rating (IARC questionnaire)

Owner step, in Play Console, App content, Content rating (https://support.google.com/googleplay/android-developer/answer/9898843). Answers that follow from the app:

| Question | Answer | Why |
| --- | --- | --- |
| Category | "All other app types" (not a game, not social or communication) | A guide with listings and reviews |
| Violence, fear, sexuality, profanity, crude humour | No | Listings and reviews; the review guidelines remove sexual, violent and abusive text (`docs/product/terms.md`) |
| Controlled substances | No | Some events may be at venues that serve alcohol; the app does not promote alcohol or sell it |
| Gambling, simulated gambling | No | |
| Users can interact or exchange content | Yes | Public reviews with a first name. There is no chat and no direct messaging |
| Shares the user's location with other users | No | The app keeps the person's last place, if they allow it, and shows it to nobody |
| Allows purchases of digital goods | No | Booking opens the host's page; no payment in the app |
| Unrestricted internet access | No | Booking pages and listings open in the phone's browser tab; host and Instagram links open in the browser or the Instagram app |

Expected result: a low IARC rating with the "Users interact" descriptor. The target audience below still restricts the listing to adults.

## Target audience and content

Owner step. Pick "18 and over" only, so it is not a Designed for Families app (https://support.google.com/googleplay/android-developer/answer/9867159). Reason: India's DPDP Act needs a parent's verifiable consent to process a child's data (section 9), which Turnout does not collect, and the notice and terms say the app is for people aged 18 and over. The app has no age question at sign-in, so neither the listing nor the forms say the age is checked.

## Other forms

| Form | Answer or source |
| --- | --- |
| Data safety | `data-safety.md`, line by line from `docs/technical/data-map.md`. |
| Permissions | `permissions.md`. The owner dumps the merged manifest from the signed bundle and compares it. |
| App category | Events (Play has an Events category; it fits a guide better than Social). Tags: Events, Local, Hobbies. |
| Contact details | Email from `GRIEVANCE_EMAIL`; website `https://<domain>`. |
| Ads | No ads. |
| News app, government app, financial features, health features, COVID-19 | No. |
| Advertising ID | Not used. Answer no. |
| User-generated content | Reviews. Terms with the review rules at `https://<domain>/terms`; moderation by the operator (hide or remove); in the app, Report on each review card opens an email to the grievance officer with the review and the event named (Play's UGC policy, https://support.google.com/googleplay/android-developer/answer/9876937). |
| Target API level | Play requires new apps to target Android 16 (API 36) from 31 August 2026 (https://developer.android.com/google/play/requirements/target-sdk). Expo SDK 58 targets it; the owner confirms on the merged manifest. |
| Closed testing | A new personal developer account must run a closed test with at least 12 testers opted in for 14 days in a row before it can apply for production (https://support.google.com/googleplay/android-developer/answer/14151465). Dates in `docs/technical/plans/mobile-play-release.md`. |
| App signing | Use Play App Signing, then copy its SHA-256 into `APP_LINKS_ANDROID_SHA256` and its SHA-1 into the Maps key restriction. |

## Release plan

Release on a Friday from 12:00 to 18:00 IST with a 20 percent staged rollout. If the host slot is not open, do not release.
