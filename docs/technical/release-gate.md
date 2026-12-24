# Release gate

The gate for the first public release of the guide app (decision P4 in `docs/product/decisions.md`) on Google Play and the Apple App Store, in India. Dates are in `docs/technical/plans/mobile-play-release.md`. The release goes to production on a Friday from 12:00 to 18:00 IST, at a 20 percent staged rollout on Play and a phased release on the App Store. It goes only when every line below is **Done** with its evidence, or is an **Owner step** that the owner has done and signed with the date and the commit. One open line blocks the release.

Progress is ticked in [issue #107](https://github.com/rogdex24/turnout/issues/107), which also lists the accounts and keys to set up, PostHog included. This file keeps the detail, the evidence and the sign-off. When an item is added or changes here, change the issue too.

"Done" means the work is in the repo and a test or a file shows it. It does not mean the check ran on the release commit; lines that must be re-run on the release commit say so. "Owner step" means it needs a person, a phone, a store console login, a production secret or a decision that this repo cannot make. A few owner steps are code decisions for the lead; they say so.

State on 2026-12-24: the store texts, both privacy forms, the privacy notice, the terms, the privacy manifest and the reviewer login fix are in the repo with tests. Counting, search, location and full PostHog use were added on 2026-12-23 (`docs/technical/plans/product-tracking.md`); they changed the notice and every answer in both privacy forms that touches location, search history or usage data. None of it has run on a phone. No production server and no PostHog project exist yet. The booking browser and "I'm coming" (2026-12-24) changed the notice and both forms again. The release is not ready. The largest open decision is item 40.

## The gate

### Code and checks

| # | Item | Status | Evidence, or what the owner does |
| --- | --- | --- | --- |
| 1 | The release-wave branches are merged into `main`, and the data map has one `going_alone` section | Done 2026-12-24 | The guide-first rewrite and product tracking came in with #105, the booking browser with #102 and "I'm coming" with #103. `test/socialSchema.test.ts` checks the data map against the tables. |
| 2 | Every required check is green on the release commit | Owner step (re-run on the release commit) | `.github/workflows/ci.yml`: open the `ci-gate` run and confirm `check`, `secrets`, `e2e-web` and `mobile-health` each ran and passed (the gate also accepts `skipped`, so look). Start `.github/workflows/mobile-device.yml` by hand on the release commit and confirm `build-android`, `build-ios`, `android-device` and `ios-device` are `success`. |
| 3 | Visual baselines cover every listed screen, including the store shots | Owner step | Home and the You tab changed on 2026-12-23 (the search button, Near me, distances, the Location row), so their baselines are out of date and will show as differences until a new run is accepted. Add the five stories marked "No" in `apps/mobile/store/screenshots.md` to `apps/mobile/.maestro/visual/stories.json`, run `mobile-device.yml`, and accept the run with `bun scripts/visual-accept.ts <run-id>` in the same change. |
| 4 | `expo-doctor` is clean | Done in CI, re-run on the release commit | The `expo-doctor` step of `mobile-health`. Locally `bun run doctor` in `apps/mobile`. |
| 5 | Every route traces to the board | Done, runs in CI | `apps/mobile/src/boardTrace.test.ts`. The new `settings/terms` route carries `// Board: B14.1`. |
| 6 | The release bundle has no secret in it | Owner step on the release commit | `cd apps/mobile && APP_VARIANT=production bunx expo export --platform android --output-dir /tmp/turnout-export && bun scripts/scan-bundle.ts /tmp/turnout-export --release`, with the production `EXPO_PUBLIC_API_URL` and Maps key. Attach the line it prints below. Repeat with `--platform ios`. |
| 7 | The dependency audit is clean at high severity | Owner step on the release commit | `bun audit`. The accepted findings are in the sign-off table below; fix or write down each new high finding. |
| 8 | No open high-severity security finding | Owner step | `docs/technical/security/masvs-app.md` and `masvs-server.md` list no open high finding for the guide. The owner re-reads both against the merged branch, because go-together's chat, report and after screens are gone and the guide added reviews and going alone. |
| 9 | The full loop by hand on a real mid-range Android phone, and on an iPhone or the iOS simulator | Owner step | Install the production build from the closed track. Answer the usage question, sign in with a code, answer the location question. Browse Events, search for something listed and something not listed, use Near me, open an event, save it, tap Book and make one real UPI payment in the browser tab, come back and answer "Did you book?". On an event with no booking page say "I'm coming", once sharing your details and once not, and check the admin's Leads page. Say you are going alone and choose to tell the host, follow the host, play a reel, open Saved, mark a past event "I went" and write a review, open Privacy notice and Terms of use on the You tab, turn usage data on and off, turn location off in the phone's settings and open the app again, delete the account. Run it in light, dark and the largest text size. Use `apps/mobile/A11Y.md` and `apps/mobile/PERF.md`. Write the phone model and the result in the sign-off table. |

### Production server, domain and links

| # | Item | Status | Evidence, or what the owner does |
| --- | --- | --- | --- |
| 10 | The production database is a fresh file, created with the owner's approval | Owner step. **Needs the owner's written yes** | The guide-first baseline (`AGENTS.md`, "Schema changes": `STEPS` is empty) runs only on a new file, and production has never been deployed. On the host: set `DB_PATH` to a path that does not exist, run `bun run sync` once to fill the catalog, then start the app server, which creates the social tables. No agent writes to a production database (`docs/technical/deploy.md`); the owner runs these commands or approves each one by name. Record the date and the host here. |
| 11 | Backups replicate | Owner step | Create the bucket and pass its `LITESTREAM_S3_*` values to `deploy/deploy.sh setup` (`docs/technical/deploy.md`). Check the replica has a generation after the first hour. Until then nothing is replicated (`docs/technical/data-map.md`, Backups). |
| 12 | Production `GET /config` returns the real grievance officer | Owner step | Set `GRIEVANCE_NAME`, `GRIEVANCE_ADDRESS`, `GRIEVANCE_EMAIL` and `GRIEVANCE_PHONE` on production (production refuses to start without them). Then `curl https://<api-domain>/api/app/v1/config` and read the four fields. The person named must be able to acknowledge a complaint within 24 hours and answer within 15 days, which the notice and the terms promise (IT Rules, 2021, rule 3(2)). |
| 13 | `/privacy`, `/terms` and `/delete-account` are live on the production domain | Done in the repo; going live is an owner step | Pages: `src/web/site/Privacy.tsx`, `Terms.tsx`, `DeleteAccount.tsx`; tests: `test/privacyPage.test.ts`, `test/termsPage.test.ts`, `test/deleteAccountPage.test.ts`. After deploy: `curl -sI https://<domain>/privacy`, `/terms` and `/delete-account` each answer 200; the privacy version reads the current `NOTICE_VERSION` in `packages/contract/app/notice.ts` and the grievance block shows real details. Replace `<domain>` in `apps/mobile/store/console-fields.md` and `apps/mobile/store/app-store/fields.md`. |
| 14 | App links work: `assetlinks.json` and `apple-app-site-association` | Owner step | Set `APP_LINKS_HOST`, `APP_LINKS_ANDROID_PACKAGE`, `APP_LINKS_ANDROID_SHA256` (the Play App Signing SHA-256 from item 25, not the upload key) and `APP_LINKS_IOS_APP_IDS` (`<team id>.<bundle id>`) on production, and the same `APP_LINKS_HOST` as an EAS variable for the production build. Check `curl -s https://<host>/.well-known/assetlinks.json` and `curl -s https://<host>/.well-known/apple-app-site-association` return JSON naming the app (both are 404 until set). Then tap a link on a phone with the store build and confirm it opens the app. |
| 15 | The reviewer login works on production | Done in the app (2026-12-13). The server values are an owner step | Release builds now accept the `+1 555-01xx` reviewer number (`apps/mobile/src/api/variant.ts`, `variant.test.ts`); before this branch they refused it. Owner: set `REVIEWER_PHONE`, `REVIEWER_OTP` and `REVIEWER_UNTIL` on production and prepare the account as `apps/mobile/store/console-fields.md` says (first name, a saved event, one attended past event, a host with a reel). Sign in from a clean install of each store build. Repeat on the submit day. |

### Product rules both stores check

| # | Item | Status | Evidence, or what the owner does |
| --- | --- | --- | --- |
| 16 | The privacy notice covers the guide as built, and the app, the site and the doc agree | Done | `packages/contract/app/notice.ts` (version 2026-12-25): phone and first name, "I'm coming" and the details a member lets a host have, saves, follows, reel saves, booking links and the answer to "Did you book?", the `/go` cookie, location, what we count and the search log, the website's counting, going alone and the host handshake, attendance and public reviews, push, opt-in Sentry and PostHog with recordings and the United States, retention, deletion, DPDP rights, the 24 hour and 15 day grievance times. `test/privacyPage.test.ts` checks the page, the doc and `GET /config` agree. |
| 17 | Terms of use with review guidelines exist and are linked in the app | Done | `packages/contract/app/terms.ts`, `/terms`, the You tab's Terms of use row (`apps/mobile/src/screens/settings/TermsView.tsx`, `TermsView.test.tsx`, `router.test.tsx`), `docs/product/terms.md`. |
| 18 | A lawyer has read the notice and the terms | Owner step | Recommended before the public launch, not a store rule. Ask specifically about the operator's legal name in the terms ("the operator who runs Turnout" today), whether the grievance officer must be resident in India for this service, and the DPDP Rules timeline (notice and rights rules apply from May 2027). Since 2026-12-23, ask these too. Can counting everyone's views and searches sit under the main notice, with no separate yes? Rule 8(3) of the DPDP Rules asks for logs to be kept at least a year (https://www.dpdpa.in/dpdpa_rules_2025/dpdpa_rules_english_2.pdf): how does that fit with deleting on request? Is a yes on one screen enough for keeping usage data and screen recordings in the United States? Can usage data stay at PostHog after the account is deleted? |
| 19 | Members can report a review from inside the app | Done | Apple 1.2 asks for "a mechanism to report offensive content and timely responses" and Play's UGC policy asks for an in-app report. Each review card on the event page has Report (`apps/mobile/src/ui/ReviewCard.tsx`, wired in `apps/mobile/src/screens/event/EventReviews.tsx`), hidden on the member's own review. It opens `mailto:<GRIEVANCE_EMAIL>` from `GET /config` with the review id, the event id and the title in the subject (`mailtoHref` in `src/model/grievance.ts`, copy in `src/copy/review.ts`). The terms (`packages/contract/app/terms.ts`, `/terms`, `docs/product/terms.md`) describe this flow; the operator hides or removes the review (`moderateReview`) and can suspend or ban. Tests: `src/ui/ReviewCard.test.tsx`, `src/screens/event/EventScreen.test.tsx` (the mailto URL, no Report on your own review), `test/termsPage.test.ts`. The host page shows only the rating rollup, no review cards, so it has nothing to report. A server report queue stays a later improvement. |
| 20 | Account deletion in the app and on the web | Built | You tab, Delete account; `/delete-account` lists what is erased and kept from `@turnout/contract/app/deletion`, the location and the usage data at PostHog included. If item 40 is decided the other way, change the PostHog line there. A request made without the app: the operator uses Erase on request (`docs/technical/runbook.md`). |
| 21 | iOS push | Owner step (lead decision) | The iOS build has no remote push (`enableRemoteNotifications: false`, `PUSH_PLATFORMS=android`). Without it, iPhone reminders and new-date notices appear only in the app's notices. Either turn it on before the App Store build (an APNs key in EAS credentials, `enableRemoteNotifications: true` in `app.config.ts`, `PUSH_PLATFORMS=android,ios` on production; a native change, so a new build) or submit without it. The listings say "get a reminder", which the in-app notice meets either way. |
| 22 | The build asks for only what the guide uses | Done | Location is back since 2026-12-23, for Near me and to see where people use Turnout: while the app is open only, after our own question. The build declares no photo or camera permission or purpose string. `apps/mobile/config/appConfig.test.ts` ("the app asks for no photo library or camera", "location is asked for while the app is open only, on both platforms, in every variant") and `apps/mobile/store/permissions.md`, which also says why the location screen has one button. A native change: see item 42. |

### Google Play

| # | Item | Status | Evidence, or what the owner does |
| --- | --- | --- | --- |
| 23 | Listing text | Done | `apps/mobile/store/listing/en-IN/*.txt`; `apps/mobile/config/storeListing.test.ts` checks the limits (30, 80, 4000) and the banned words. |
| 24 | Data safety form matches the data map | Answers done in the repo. Form entry is an owner step, after item 40 | `apps/mobile/store/data-safety.md` cites each `table.column`; the test fails on a missing or unknown column. Precise location, search history and device ids are now "collected". Enter it in Play Console and read it back against the file. |
| 25 | Play App Signing keys on the app link file and the Maps key | Owner step | After the first upload, copy the Play App Signing SHA-256 to `APP_LINKS_ANDROID_SHA256` and the SHA-1 to the Maps key restriction. Install from the Play track and confirm a link opens the app and any map draws. |
| 26 | Target API level and the merged manifest | Owner step | Play requires Android 16 (API 36) for new apps from 31 August 2026 (https://developer.android.com/google/play/requirements/target-sdk). Check `targetSdkVersion` in `bundletool dump manifest --bundle=app.aab`, and compare the permissions with `apps/mobile/store/permissions.md`. |
| 27 | Content rating, target audience 18+, category Events, App access note, ads, contact | Owner step | Answers in `apps/mobile/store/console-fields.md`. |
| 28 | Closed test: 12 testers opted in for 14 days in a row | Owner step | https://support.google.com/googleplay/android-developer/answer/14151465. Start with 15 or more. Count only, no names, in the roster in `docs/technical/plans/mobile-play-release.md`. Then apply for production access and wait for Google's answer. |
| 29 | Screenshots, the 512 icon and the 1024 by 500 feature graphic | Owner step | `apps/mobile/store/screenshots.md` and the brief in `docs/product/launch-kit.md`. |

### Apple App Store

| # | Item | Status | Evidence, or what the owner does |
| --- | --- | --- | --- |
| 30 | Apple developer account, bundle id and the App Store Connect app record | Owner step | Enrol (an organisation needs a D-U-N-S number and takes longer than an individual), register the production bundle id from `apps/mobile/config/variants.ts`, create the app in App Store Connect with availability India only, and give EAS the credentials (`eas credentials`). |
| 31 | Listing text | Done | `apps/mobile/store/app-store/*.txt`; the test checks Apple's limits (30, 30, 170, 4000, 100), the banned words and the keyword format. |
| 32 | Privacy labels match the data map | Answers done in the repo. Entry is an owner step, after item 40 | `apps/mobile/store/app-store/privacy-labels.md`, checked by the same test as the Play form. |
| 33 | Privacy manifest | Done in the repo. Owner checks the first upload | `ios.privacyManifests` in `apps/mobile/app.config.ts`; `config/appConfig.test.ts` fails when a library declares a reason the app does not. Owner: watch for an ITMS-91053 email after the first TestFlight upload and follow `apps/mobile/store/app-store/privacy-manifest.md`. |
| 34 | Export compliance | Done in the repo. Owner answers the one-time questions | `ITSAppUsesNonExemptEncryption: false` (tested). The MMKV cache encryption note and the answers are in `apps/mobile/store/app-store/fields.md`. |
| 35 | Age rating, category, URLs, App Review notes with the demo account | Owner step | `apps/mobile/store/app-store/fields.md`. |
| 36 | App Review passes | Owner step | Submit the build from TestFlight with the notes. Plan for one rejection round (typical review is one to two days). Answer in App Store Connect, fix, resubmit. Set "Manually release this version" so it goes out in the host slot (item 38). |

### Release day

| # | Item | Status | Evidence, or what the owner does |
| --- | --- | --- | --- |
| 37 | Sentry and PostHog retention recorded | Owner step | Read the retention in each project's settings (PostHog has one for events and one for recordings) and write it in `apps/mobile/store/data-safety.md` notes and the sign-off table. |
| 38 | The host slot is open: Friday 12:00 to 18:00 IST | Owner step. **Blocks the release if not open** | Confirm with the host before starting. If the slot is not open the release waits for the next one. |
| 39 | Staged rollout with a way back | Owner step | Play: production release at 20 percent; watch Sentry and the sign-in rate for a day before raising it; halt in Play Console if something is wrong. App Store: release manually with phased release on; pause it in App Store Connect if needed. A fix goes out as a new build or an EAS Update. |

### Usage data, location and search

| # | Item | Status | Evidence, or what the owner does |
| --- | --- | --- | --- |
| 40 | What happens at PostHog when an account is deleted | Owner step (decision). **Blocks both store forms** | Google Play and Apple ask that deleting an account deletes its data, and Google names service providers. On 2026-12-23 the owner chose not to delete PostHog data automatically. `apps/mobile/store/data-safety.md`, "Deletion and PostHog", quotes the rules and gives the two ways out: have the server delete the person at PostHog on erasure (recommended), or keep the decision and accept that a reviewer can refuse the app. |
| 41 | The PostHog project exists and its switches are set | Owner step | `docs/technical/plans/product-tracking.md`, "At deploy". Then open the website and use the app once with a yes, and see both arrive in PostHog under the right names: a member id for the app, no person for the website. On an iPhone, also sign out and check that the one flags request after it still holds no member id: its device id outlives a sign-out. |
| 42 | The store builds are made from `main` after #103 (2026-12-24) | Owner step | `expo-web-browser` (the booking browser), `expo-location`, `@posthog/react-native-plugin`, `expo-device` and `expo-localization` are native. An EAS Update cannot add them, so every development, preview and production build must be new. |
| 43 | A recording from each platform shows no text and no picture | iPhone: done. Android: owner step | On an iPhone simulator on 2026-12-24 all text, pictures, fields, the code boxes and the Instagram embed were black. For Android, say yes to usage data on a phone. Go through Home, an event, a reel, the You tab and the phone number screen. Watch the recording in PostHog. A readable name, number, title or face blocks the release: turn session recording off in the PostHog project and it stops without a new build. |
| 44 | Our own accounts are not counted | Owner step | Set `STATS_EXCLUDED_MEMBERS` on production to the member ids of the team and the reviewer account, and restart the app server and the admin, which both read it (`docs/technical/deploy.md`). |

## Things this gate does not claim

- No test here proves the app works on a real phone. Items 9, 14 and 25 are the real-device checks.
- Nothing here checks the age, the identity or the conduct of a member or a host. The listings, the notice and the terms do not claim it.
- Resilience is at MASVS L1 only (`docs/technical/security/masvs-app.md`). There is no certificate pinning in v1.

## Sign-off

Fill in at release time. One row per owner step, with the date, the commit and who did it.

| Item | Date | Commit or build | Result | Who |
| --- | --- | --- | --- | --- |
| 1 | 2026-12-24 | `bfa9f00` | merged, CI green on the same code | agent |
| 2 | | | | |
| 6 (scan lines, Android and iOS) | | | | |
| 7 (audit result) | 2026-12-08 | branch `deps/react-19.3.1-audit` | 1 high accepted (`zod` 3 under `shadcn` and `@google/design.md`, build tools only), 1 critical and 2 high held (`cross-spawn` 7.0.6, Windows only, build tools only; DECISIONS.md 2026-12-08), 5 moderate | agent |
| 9 (phone model, light, dark, largest text) | | | | |
| 10 (fresh production file, owner's yes) | | | | |
| 37 (Sentry and PostHog retention) | | | | |
| 40 (PostHog and account deletion: which way) | | | | |
| 43 (recordings, Android and iOS) | | | | |
