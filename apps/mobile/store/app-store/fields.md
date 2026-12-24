# App Store Connect fields

Everything for the App Store submission that is not the listing text (`name.txt`, `subtitle.txt`, `promotional-text.txt`, `description.txt`, `keywords.txt`) or the privacy labels (`privacy-labels.md`). Anything in angle brackets is a placeholder. Nothing here is a secret.

## App information

| Field | Value | Note |
| --- | --- | --- |
| Name | `name.txt` ("Turnout: Hyderabad events") | 30 characters. Apple refuses a name another developer holds; if it is taken, try "Turnout Hyderabad" and change `name.txt` and the Play title together |
| Subtitle | `subtitle.txt` | 30 characters |
| Bundle id | `app.config.ts` production variant | Registered in the Apple developer account by the owner |
| Primary category | Lifestyle | A guide to things to do. Not Social Networking: there is no feed of people, and that category invites the scrutiny of a social app |
| Secondary category | Entertainment | |
| Content rights | "Does not contain, show or access third-party content" is false: answer that it shows third-party content and that we have the rights | Event posters and details are shown as hosts publish them, with a link to the host; reels play through Instagram's own embed |
| Availability | India only | Keeps the export compliance answer simple (no French encryption declaration) and matches the product |
| Price | Free, no in-app purchases | |

## URLs

| Field | Value |
| --- | --- |
| Privacy policy URL | `https://<domain>/privacy` |
| Support URL | `https://<domain>/terms` (it ends with the grievance officer's name, email and phone, which Apple accepts as contact information) |
| Marketing URL (optional) | `https://<domain>` |
| User privacy choices URL (optional) | `https://<domain>/delete-account` |

## Age rating questionnaire

App Store Connect, App information, Age Rating (https://developer.apple.com/help/app-store-connect/reference/app-information/age-ratings-values-and-definitions).

| Item | Answer | Why |
| --- | --- | --- |
| Parental controls | No | |
| Age assurance | No | There is no age check; nothing claims one |
| Unrestricted web access | No | Booking pages and listings open in Safari View Controller, whose address field is read-only; host and Instagram links open outside the app; the reels web view loads Instagram embeds only |
| User-generated content | Yes | Public reviews with a first name. Moderated by the operator; review rules in the terms |
| Social media | No | No profiles, feeds of people or following of people |
| Messaging and chat | No | |
| Shared location | No | The app keeps the person's own last place, if they allow it. No other person sees it |
| Advertising | No | |
| Profanity or crude humour, horror or fear | None | |
| Alcohol, tobacco or drug use or references | None | Some events are at venues with a bar; the app does not depict or promote drinking |
| Dating and relationships | None | Not a dating app |
| Medical or treatment information, health or wellness topics | None | Some listings are runs or yoga; answer "Infrequent" for health or wellness topics only if the reviewer asks |
| Sexual content, nudity, mature or suggestive themes | None | |
| Violence of any kind, guns or weapons | None | |
| Gambling, simulated gambling, contests, loot boxes | None | |

Expected calculated rating: 4+. If App Store Connect offers to set a higher age rating than the calculated one, pick 18+, to match the terms and the Play target audience (DPDP Act section 9, see `docs/product/privacy-policy.md`). If it does not, leave 4+ and keep "for people aged 18 and over" in the terms and the description; do not claim an age check.

## App Review information

Guideline 2.1 asks for a demo account and a live back end when the app has a sign-in (https://developer.apple.com/app-store/review/guidelines/#app-completeness). Fill "Sign-in required" with the demo account and paste the notes.

| Field | Value |
| --- | --- |
| User name | `<REVIEWER_PHONE>` (the full +1 555-01xx number) |
| Password | `<REVIEWER_OTP>` (the 6-digit code; there is no password) |
| Contact | The owner's name, phone and email, entered in App Store Connect only |

Notes for the reviewer:

```text
Turnout is a guide to community events in Hyderabad, India: board games, run clubs, workshops and meetups that people can go to on their own. Every listing says what happens when you arrive alone, as the host describes it.

Sign in: type the phone number above in full, starting with +1, then the 6-digit code above. This review number always accepts that code; no WhatsApp message is sent. The account already has a first name.

Before the phone number the app asks whether to share usage data, and after the code whether to use your location. Both are optional and the app works the same without them. Location is used only while the app is open, for "Near me" on the Events tab, which lists events within 5 km. Outside Hyderabad it is empty.

What to try:
1. Events tab: browse this week's events, or tap the search box to look one up by name, host or area. Open one to see the newcomer details, the price and the host.
2. Tap Save. The event appears on the Saved tab. A reminder notice is written before it starts.
3. Say you are going alone on the event page. The event shows how many people are going alone through Turnout once two or more are, as a number only. You can choose to let the host's team see your first name before the event.
4. Open the host's page and follow them. The Reels tab plays the hosts' public Instagram reels through Instagram's embed.
5. Saved, past events: one event is marked as attended. Open it and write a review. Reviews are public with a first name only, and our team removes ones that break the rules in the terms.
6. You tab: privacy notice, terms of use, grievance officer, "Share usage data" (off unless you said yes to it), Location and Delete account, which deletes the account in the app after a code.

Why this is more than a website: an account keeps your saves, follows and going-alone choices, sends reminders and new-date notices, and lets you review events you attended. Booking opens the host's own page in the phone's browser tab. When a host has no page, "I'm coming" puts you on a list and asks if the host may have your name and number; you can say no and still be on it. Turnout sells nothing and takes no payment.

To report a review: tap Report under it on the event page. Your email app opens a message to the grievance officer with the review and the event named. We acknowledge within 24 hours.
```

The guidelines a reviewer is likely to check, and where the app meets each:

| Guideline | What it asks | Where |
| --- | --- | --- |
| 4.2, 4.2.2 Minimum functionality | More than a repackaged website or a "content aggregator or collection of links" | Account features: saves with reminders, follows with new-date notices, going alone with the host handshake, reviews. Say so in the notes above |
| 5.1.1(i) Privacy policy | Linked in App Store Connect and inside the app; says what is collected, uses, retention, deletion | `/privacy`; the You tab, Privacy notice |
| 5.1.1(iv) Access | Permission requests respect the person's choice and do not push them | Our location screen has one button, "Continue", and the phone's own question follows it. Only on a phone that answered that question already does the screen have "Not now" too. After a no the app works the same and areas are picked by hand (`../permissions.md`, iOS notes) |
| 5.1.1(v) Account deletion | Apps that create accounts offer deletion in the app, and it deletes the data that goes with the account | You tab, Delete account; `test/deleteAccountPage.test.ts` for the public page. Open point: usage data at PostHog stays (`privacy-labels.md`, note 4) |
| 1.2 User-generated content | A filter, a way to report with timely responses, a way to block abusive users, published contact | Review rules and moderation (hide, remove); grievance contact; the operator can suspend or ban an account. Report on each review card opens an email to the grievance officer naming the review and the event |
| 2.1 App completeness | Demo account, back end live | Above |
| 5.1.2 Data use and sharing | No tracking without App Tracking Transparency | No tracking; `NSPrivacyTracking: false` |

## Export compliance

`ITSAppUsesNonExemptEncryption` is `false` in `app.config.ts` (`ios.infoPlist`), so App Store Connect does not ask on each upload (https://docs.expo.dev/submit/testflight/, https://developer.apple.com/help/app-store-connect/manage-app-information/overview-of-export-compliance).

Why `false` is the answer:

- Network traffic is HTTPS through the system's networking stack.
- Secrets go in the iOS Keychain (`expo-secure-store`), and hashing uses the system's crypto (`expo-crypto`). Both are Apple's own encryption.
- One exception to know about: the local cache file is encrypted with AES-256 by `react-native-mmkv`, with a key kept in the Keychain (`src/api/mmkvStore.ts`). That is a standard algorithm the library ships itself, not Apple's. It protects the app's own data on the phone, and the app's purpose is not information security, which the US rules exclude from control; Apple's own page says an app that uses a standard algorithm outside the OS needs a French declaration only when it is offered in France. Turnout is available in India only.

Owner step: when App Store Connect shows the export questions anyway (it does once per app even with the key set), answer that the app uses encryption, that it qualifies for the exemption for encryption limited to the app's own data and standard protocols, and that it is not available in France. If the owner prefers no exception at all, the cache can drop MMKV encryption (`encryptionKey`), which is a code change for the lead.
