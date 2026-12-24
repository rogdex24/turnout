# App Store privacy labels

The answers for App Store Connect, App Privacy (https://developer.apple.com/app-store/app-privacy-details/). Every answer cites the `table.column` rows of `docs/technical/data-map.md` it comes from, and `config/storeListing.test.ts` fails when a cited column is not in that file or a required one is missing. They say the same as the Play form in `../data-safety.md`; if one changes, change both. Traced 2026-12-24 against notice version 2026-12-25.

Apple's words, used below: "collected" means sent off the device and kept longer than needed to serve the request. "Linked to you" means tied to the account. "Tracking" means linking our data with other companies' data for advertising, or sharing it with a data broker. Optional data still has to be declared (Apple: "Optional disclosure" applies only to data that is rare, not part of the main purpose, and clearly opted into each time; usage data does not qualify, so it is declared).

## Top-level answers

| Question | Answer | Why |
| --- | --- | --- |
| Do you or your third-party partners collect data from this app? | Yes | Table below |
| Is data used to track the user? | No, for every type | No advertising SDK, no data broker, no IDFA. The privacy manifest says `NSPrivacyTracking: false` (`privacy-manifest.md`) |
| Privacy policy URL | `https://<domain>/privacy` | Same page as Play (`../console-fields.md`) |
| User privacy choices URL (optional) | `https://<domain>/delete-account` | Lists what is deleted and kept, and how to ask without the app |

## Data types

| Apple category and type | Collected | Linked to you | Used for tracking | Purposes to tick | Cited rows in `docs/technical/data-map.md` |
| --- | --- | --- | --- | --- | --- |
| Contact Info > Phone Number | Yes | Yes | No | App Functionality | `member_private.phone`; `otp_challenge.phone_hash`; `ban.phone_hash` (banned numbers only, one-way); `rsvp.shared_at` (sent to an event's host only when the member agrees). Meta delivers the sign-in code on WhatsApp (Third parties) |
| Contact Info > Name | Yes (first name) | Yes | No | App Functionality | `member_private.first_name`; `review.member_id` (the name shown with a public review); `going_alone.tell_host` and `going_alone.member_id` (passed to the host only when the member asks); `rsvp.shared_at` (the same, for an event with no booking page) |
| Location > Precise Location | Yes, after a yes in the app and to the phone | Yes | No | App Functionality, Analytics | `member_location.lat`; `member_location.lng`; `member_location.accuracy_m`; `member_location.member_id`. Rounded to three decimals. Apple counts three or more decimals as precise |
| Location > Coarse Location | Yes, same condition | Yes | No | App Functionality, Analytics | `member_location.area`; `view_log.viewer_area` and `search_log.searcher_area` (without the account). The area name goes to PostHog on the person after a yes to usage data |
| Search History | Yes | Yes | No | App Functionality, Analytics | `search_log.text`; `search_log.opened_event_id`. Our own rows name no account. After a yes to usage data PostHog gets the same text under the member id, so the label is "linked" |
| Identifiers > User ID | Yes | Yes | No | App Functionality, Analytics | `member.id`; `rsvp.instagram` (optional, for one event's host, deleted when the event starts); `auth_session.member_id`; `consent_record.given_at` (proof of the notice the account agreed to). PostHog knows the person by the member id after a yes to usage data (Third parties) |
| Identifiers > Device ID | Yes, after a yes to usage data | Yes | No | Analytics | Third parties: PostHog. A random id the SDK makes for this install. It is neither the advertising id nor the vendor id, so a narrow reading leaves it out; we declare it |
| Usage Data > Product Interaction | Yes | Yes | No | App Functionality, Analytics | `event_save.event_id`; `follow.organiser_id`; `follow.series_id`; `reel_save.reel_id`; `outbound_click.member_id`; `going_alone.event_id`; `rsvp.event_id`; `attendance.event_id`; `notice.kind`. Views, counted for everyone: `view_log.kind`; `view_log.target_id`; `view_log.viewer` (no account on the row). Analytics: screens, taps and events at PostHog under the member id, after a yes to usage data (Third parties) |
| Usage Data > Other Usage Data | Yes, after a yes to usage data | Yes | No | Analytics | Third parties: PostHog. Recordings of the screen with text, pictures and web views hidden, and answers to a survey shown in the app. PostHog's own privacy manifest names this type and Product Interaction |
| Purchases > Purchase History | Yes, a yes or no per event only | Yes | No | App Functionality, Analytics | `booking_answer.event_id`; `booking_answer.is_booked` (the answer to "Did you book?"; no price, order or payment detail) |
| User Content > Other User Content | Yes | Yes | No | App Functionality | `review.rating`; `review.newcomer_friendly`; `review.was_welcomed`; `review.would_return`; `review.body`; `review.state` |
| Diagnostics > Crash Data | Yes, after a yes to usage data | No | No | App Functionality | Third parties: Sentry, `sendDefaultPii: false`, no user, no screenshots or replay |
| Diagnostics > Performance Data | Yes, after a yes to usage data | No | No | App Functionality | Third parties: Sentry, timings for one screen load in ten, with the requests it made and no query on their addresses |
| Diagnostics > Other Diagnostic Data | Yes, after a yes to usage data | No | No | App Functionality | Same Sentry events (breadcrumbs, scrubbed) |

## Not collected

Contacts, Health and Fitness, Financial Info, Sensitive Info, Browsing History, Photos or Videos, Audio, Emails or Text Messages, Advertising Data.

Push token: the iOS build has no remote push yet (`enableRemoteNotifications: false` in `app.config.ts`; `device.platform` and `PUSH_PLATFORMS` decide where pushes go), so no `device.expo_token` leaves an iPhone today. When iOS push is turned on, the token goes under Device ID with the purpose App Functionality.

`outbound_click.anon_id` is set by the public website only, never by the app, so it is not part of the label.

## Notes the owner needs

1. Apple asks for every data type the third-party code in the app collects too. Sentry and PostHog are the only SDKs that send data off the phone, both after consent, and PostHog keeps it in the United States; Meta (WhatsApp) receives the phone number from our server, not from the app, and Instagram's embed loads in a web view with only the IP address and the reels viewed.
2. Labels can be edited at any time without a new build. Re-read this file on the release commit and enter it by hand.
3. Old profile data (`member_private.photo_key`, `member_private.gender`) is not collected by this app version, so it is not declared; see `../data-safety.md` for the reasoning.
4. Deletion. Apple says that deleting an account "removes the account from the developer's records, along with any data associated with the account that the developer isn't legally required to maintain" (https://developer.apple.com/support/offering-account-deletion-in-your-app/). On 2026-12-23 the owner chose not to delete PostHog data automatically, so what PostHog holds under the member id stays after a deletion unless the person asks. The labels have no field for this, but do not tell App Review that deletion removes everything. `../data-safety.md`, "Deletion and PostHog", has the two ways out.
5. The labels are entered by hand and `ios.privacyManifests` does not list data types (`privacy-manifest.md`). PostHog's own manifest marks its data as not linked. In this app it is linked, because we give PostHog the member id, so the labels say "linked".
