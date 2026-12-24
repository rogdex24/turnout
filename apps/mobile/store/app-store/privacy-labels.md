# App Store privacy labels

The answers for App Store Connect, App Privacy (https://developer.apple.com/app-store/app-privacy-details/). Every answer cites the `table.column` rows of `docs/technical/data-map.md` it comes from, and `config/storeListing.test.ts` fails when a cited column is not in that file or a required one is missing. They say the same as the Play form in `../data-safety.md`; if one changes, change both. Traced 2026-12-24 against notice version 2026-12-24.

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
| Identifiers > User ID | Yes | Yes | No | App Functionality | `member.id`; `rsvp.instagram` (optional, for one event's host, deleted when the event starts); `auth_session.member_id`; `consent_record.given_at` (proof of the notice the account agreed to) |
| Usage Data > Product Interaction | Yes | Yes | No | App Functionality, Analytics | `event_save.event_id`; `follow.organiser_id`; `follow.series_id`; `reel_save.reel_id`; `outbound_click.member_id`; `going_alone.event_id`; `rsvp.event_id`; `attendance.event_id`; `notice.kind`. Analytics: PostHog events after "Share usage data", with no person id (Third parties) |
| Purchases > Purchase History | Yes, a yes or no per event only | Yes | No | App Functionality, Analytics | `booking_answer.event_id`; `booking_answer.is_booked` (the answer to "Did you book?"; no price, order or payment detail) |
| User Content > Other User Content | Yes | Yes | No | App Functionality | `review.rating`; `review.newcomer_friendly`; `review.was_welcomed`; `review.would_return`; `review.body`; `review.state` |
| Diagnostics > Crash Data | Yes, after "Share usage data" | No | No | App Functionality | Third parties: Sentry, `sendDefaultPii: false`, no screenshots or replay |
| Diagnostics > Other Diagnostic Data | Yes, after "Share usage data" | No | No | App Functionality | Same Sentry events (breadcrumbs, scrubbed) |

## Not collected

Location (no column holds a person's position, and the app declares no location permission), Contacts, Health and Fitness, Financial Info, Sensitive Info, Browsing History, Search History, Photos or Videos, Audio, Emails or Text Messages, Advertising Data, Device ID.

Push token: the iOS build has no remote push yet (`enableRemoteNotifications: false` in `app.config.ts`; `device.platform` and `PUSH_PLATFORMS` decide where pushes go), so no `device.expo_token` leaves an iPhone today. When iOS push is turned on, the token is still not an Apple "Device ID" (it is not an advertising or vendor id), and no label changes, but re-read this file then.

`outbound_click.anon_id` is set by the public website only, never by the app, so it is not part of the label.

## Notes the owner needs

1. Apple asks for every data type the third-party code in the app collects too. Sentry and PostHog are the only SDKs that send data off the phone, both after consent; Meta (WhatsApp) receives the phone number from our server, not from the app, and Instagram's embed loads in a web view with only the IP address and the reels viewed.
2. Labels can be edited at any time without a new build. Re-read this file on the release commit and enter it by hand.
3. Old profile data (`member_private.photo_key`, `member_private.gender`) is not collected by this app version, so it is not declared; see `../data-safety.md` for the reasoning.
