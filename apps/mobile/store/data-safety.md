# Data safety answers

For the Play Console "Data safety" form (https://support.google.com/googleplay/android-developer/answer/10787469). Every answer cites the `table.column` rows of `docs/technical/data-map.md` it comes from, and `config/storeListing.test.ts` fails when a cited column is not in that file or a required one is missing. If a column is added or changes who sees it, the answer here changes in the same commit. Last traced 2026-12-24 against the data map and `docs/product/privacy-policy.md` (notice version 2026-12-24), for the guide app: sign-in asks for a phone number and a first name only.

Google's words, used below: "collected" means sent off the phone to us or a service we use. "Shared" means handed to another party who is not only processing it on our behalf. Data used only on the phone is not collected.

## Form-level answers

| Question | Answer | Why |
| --- | --- | --- |
| Does the app collect or share any of the required user data types? | Yes | Table below |
| Is all of the user data collected by your app encrypted in transit? | Yes | TLS only; no cleartext in release builds (`docs/technical/security/masvs-app.md`, NETWORK-1) |
| Do you provide a way for users to request that their data is deleted? | Yes | Delete account on the You tab (a code is sent on WhatsApp), and the account deletion URL `https://<domain>/delete-account` in `console-fields.md` |
| Is the app designed for children? | No | Target audience 18 and over (`console-fields.md`); the notice says "Turnout is for people aged 18 and over" |
| Data sold, or used for advertising | No | "We do not sell your data and we do not show advertising" (`docs/product/privacy-policy.md`) |

## Data types collected

Required means the app cannot do its job without it and the person cannot turn it off. Optional means the person can use the app without it.

| Play category and type | Collected | Shared | Required or optional | Purposes to tick | Cited rows in `docs/technical/data-map.md` | How long (from the data map) |
| --- | --- | --- | --- | --- | --- | --- |
| Personal info > Phone number | Yes | Yes, with Meta (the WhatsApp message carries it), and with the host of an event that has no booking page, only when the member agrees to share it | Required | App functionality, Account management, Fraud prevention, security and compliance | `member_private.phone` ("The sign-in identity and where the code is sent"); `otp_challenge.phone_hash` (keyed hash, 1 day); `otp_challenge.wamid`; Third parties: Meta (WhatsApp Cloud API) "The phone number and the sign-in code"; `rsvp.shared_at` (the member agreed); `rsvp.passed_at` (our team sent it) | Until the account is deleted; erasure deletes the `member_private` row; a host keeps what we sent from an "I'm coming" list, and we ask them to delete it |
| Personal info > Phone number (the ban hash) | Yes, as a keyed hash only | No | Required for banned people only | Fraud prevention, security and compliance | `ban.phone_hash` ("HMAC-SHA256 of the E.164 number with `BAN_PEPPER`"; "the phone cannot be read back from it"); `ban.reason` | Until the operator lifts it |
| Personal info > Name | Yes (first name only) | Yes, with the host of an event, only when the member asks us to tell the host they are going alone, or agrees to share their details with the host of an event that has no booking page | Required | App functionality | `member_private.first_name` ("Shown with the member's public reviews"); `review.member_id` ("the first name is read through it"); `going_alone.tell_host`; `going_alone.member_id` ("the host's team sees the first name only, with `tell_host = 1`, from 24 hours before the event until it ends"); `rsvp.shared_at` | Until the account is deleted; the going-alone name is not kept for the host after the event ends; a host keeps what we sent from an "I'm coming" list, and we ask them to delete it |
| Personal info > User IDs (the Instagram name typed on "I'm coming") | Yes | Yes, with that event's host, and only when the member agrees | Optional | App functionality | `rsvp.instagram` | Until the event starts |
| Personal info > User IDs (the member id) | Yes | No | Required | App functionality, Account management | `member.id`; `auth_session.member_id`; `device.member_id` | The member id stays as the tombstone id |
| App activity > App interactions (saves, follows, booking-link opens, "I'm coming", going alone, "I went") | Yes | No | Required | App functionality, Analytics (attribution counts for hosts) | `event_save.event_id` ("drives the reminder"); `follow.organiser_id`; `follow.series_id`; `outbound_click.member_id` ("Set to null when the member is deleted; the count stays"); `outbound_click.channel`; `outbound_click.ref_code`; `going_alone.event_id` (public as a count of 2 or more, never names); `rsvp.event_id` (the host as a count); `attendance.event_id`; `attendance.method`; `notice.kind`; `reel_save.reel_id` | Until the person removes it or deletes the account; a click keeps its count without the member |
| Financial info > Purchase history (the answer to "Did you book?") | Yes, a yes or no per event only | No | Optional (the person can leave it unanswered) | App functionality, Analytics (attribution counts for hosts) | `booking_answer.event_id`; `booking_answer.is_booked` ("Their word, never proof of a payment"). No price, order or payment detail: tickets are bought on the host's page | Until the account is deleted; the person can change it until the event starts |
| App activity > Other user-generated content (reviews) | Yes | No | Optional (the person chooses to write one) | App functionality | `review.rating`; `review.newcomer_friendly`; `review.was_welcomed`; `review.would_return`; `review.body` ("Up to 500 characters"); `review.state`. Visible reviews are public with the first name only | Until the account is deleted |
| App activity > App interactions (usage analytics) | Yes, only after the person turns on "Share usage data" | No (PostHog processes it for us) | Optional | Analytics | Third parties: PostHog. Ten typed events (`app_opened`, `event_viewed`, `book_tapped`, `event_saved`, `host_followed`, `review_posted`, `going_alone_set`, `coming_set`, `event_shared`, `host_shared`) carrying event or host ids, a flag or a rating only; no autocapture, no recordings, no person id, the SDK id lives in memory (`src/analytics/events.ts`, `posthog.ts`) | Set by the PostHog project; owner records the retention |
| App info and performance > Crash logs, Diagnostics | Yes, only after "Share usage data" | No (Sentry processes it for us) | Optional | Analytics, App functionality | Third parties: Sentry, with `sendDefaultPii: false`, scrubbed events, no screenshots, no replay (`src/analytics/sentry.ts`, `scrub.ts`) | Set by the Sentry project; owner records the retention |
| Device or other IDs (push token) | Yes | Yes, with Expo (push service) and Google FCM behind it | Optional (the person can refuse the notification permission) | App functionality | `device.expo_token`; `device.platform`; `device.session_id`; `notice.push_state`; Third parties: Expo and Google FCM "The device's push token and a generic title and body with the notice kind and two ids" | Until sign-out, deletion or `DeviceNotRegistered` |
| Consent record | Yes | No | Required | Account management, Fraud prevention, security and compliance | `consent_record.notice_version`; `consent_record.given_at` | 1 year after the account ends, under a number that does not name the person |

## Not from the app

`outbound_click.anon_id` is a random id from a cookie scoped to `/go` on the public website. The app never sets or sends it (app clicks carry `outbound_click.member_id` instead), so it is not part of this form. The privacy notice covers it under "On the website".

## Data held from earlier versions, no longer collected

An earlier version of the app asked for a gender, a profile photo and an Instagram or LinkedIn handle on the profile. The guide app asks for none of them there (the optional Instagram name on "I'm coming" is a row above). What a person gave then is kept until they delete the account, as the notice says: `member_private.gender`, `member_private.group_kind_pref` and `member_private.photo_key` (the file under `photos/` in the object store). The handle and ticket tables went with go-together and are no longer created. Because a new install never sends these, the form does not tick Photos or Other info. Before the public launch no real member used the earlier builds outside the closed test, so the owner may leave them unticked; if any closed-test account still holds a photo, ticking Photos as "collected" is the safer reading.

## Data types not collected

| Play type | Answer | Why |
| --- | --- | --- |
| Location (approximate or precise) | Not collected | No column holds a person's position, and the app declares no location permission (`permissions.md`). A venue's point belongs to the venue, not the person |
| Email address, Address, Race and ethnicity, Political or religious beliefs, Sexual orientation | Not collected | No column holds them |
| Financial info other than the answer above (payment info, credit score), Health and fitness | Not collected | Tickets are bought on the host's page, which opens in the phone's browser tab. The app sees nothing typed or paid there |
| Contacts, Calendar | Not collected | No permission asked |
| Photos, Audio, Camera, Videos | Not collected | No screen opens the picker or the camera; camera and microphone permissions are blocked (`permissions.md`). Reels are Instagram embeds that the phone loads from Instagram |
| Web browsing history, Search history | Not collected | No column holds them |
| Advertising ID | Not collected | No advertising SDK |

## Notes the owner needs

1. Phone, name, push token and the retention answers are the ones Google reviewers look at. Each is a row above with its source line; if the data map changes, change this file first.
2. Meta, Expo, Google FCM and the host (for the details the member chose to share) are declared as sharing, because the data map and the privacy notice name them as receiving the data. Google's definition excludes a service provider that only processes data for us, so a stricter reading could mark Meta, Expo and FCM "not shared". Declaring sharing is the safer answer. The host is a separate party, so the name, phone and Instagram rows stay "shared" whatever reading is chosen.
3. Sentry and PostHog are marked "not shared" because they only process for us and run only after consent. Their retention is set in their own consoles and is not in the data map: the owner fills it in before submitting.
4. Data that stays after account deletion, as the privacy notice says: the consent record (1 year, under a number that does not name the person), booking-link counts without the member, the ban hash, and Litestream copies of rows that age out within 7 days. Answer "Yes, users can request deletion" and point to the deletion page, which lists them.
5. The going-alone rows come from the `going_alone` table built on the going-alone branch. If its columns or its 24 hour window change before release, change the data map, this file and `app-store/privacy-labels.md` together.
6. The form is entered in Play Console by hand. Nothing here submits it. The release gate item "Data safety matches `docs/technical/data-map.md`" is ticked only after the owner has entered this form and re-read it against the data map on the release commit.
