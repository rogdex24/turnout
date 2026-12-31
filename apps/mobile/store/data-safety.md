# Data safety answers

For the Play Console "Data safety" form (https://support.google.com/googleplay/android-developer/answer/10787469). Every answer cites the `table.column` rows of `docs/technical/data-map.md` it comes from, and `config/storeListing.test.ts` fails when a cited column is not in that file or a required one is missing. If a column is added or changes who sees it, the answer here changes in the same commit. Last traced 2026-12-28 against the data map and `docs/product/privacy-policy.md` (notice version 2026-12-28), for the guide app: sign-in asks for a phone number and a first name, then two questions a person can turn down, usage data and location.

Google's words, used below: "collected" means sent off the phone to us or a service we use. "Shared" means handed to another party who is not only processing it on our behalf. Data used only on the phone is not collected.

## Form-level answers

| Question | Answer | Why |
| --- | --- | --- |
| Does the app collect or share any of the required user data types? | Yes | Table below |
| Is all of the user data collected by your app encrypted in transit? | Yes | TLS only; no cleartext in release builds (`docs/technical/security/masvs-app.md`, NETWORK-1) |
| Do you provide a way for users to request that their data is deleted? | Yes | Delete account on the You tab (a code is sent on WhatsApp), and the account deletion URL `https://<domain>/delete-account` in `console-fields.md`. It deletes the data on our server. Usage data at PostHog is deleted only when the person asks for it: read "Deletion and PostHog" below before you answer |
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
| Personal info > User IDs (the member id) | Yes | No | Required | App functionality, Account management, Analytics | `member.id`; `auth_session.member_id`; `device.member_id`. After a yes to usage data the member id also names the person at PostHog (Third parties) | The member id stays as the tombstone id, and at PostHog |
| Location > Precise location | Yes, only after the person says yes in the app and to the phone | No | Optional | App functionality (Near me), Analytics (which areas people use Turnout in) | `member_location.lat` and `member_location.lng` ("rounded to three decimals, about 110 m"); `member_location.accuracy_m`; `member_location.at`. Linked to the account through `member_location.member_id`. Google calls anything finer than 3 square kilometres precise, so the rounding does not make it approximate. Not processed ephemerally: the last place is stored | One row, replaced by the next place. Deleted when the person turns location off and opens the app, and with the account |
| Location > Approximate location | Yes, same condition | No | Optional | App functionality, Analytics | A person can allow an approximate place only, and it is stored the same way. The area name, `member_location.area`, is copied to `view_log.viewer_area` and `search_log.searcher_area` without the account, and goes to PostHog on the person after a yes to usage data | The row as above. The area on a search stays 1 year, on a view it has no end date |
| App activity > App interactions (saves, follows, booking-link opens, "I'm coming", going alone, "I went") | Yes | No | Required | App functionality, Analytics (attribution counts for hosts) | `event_save.event_id` ("drives the reminder" and the notice that an event moved or is called off, as do the next three); `follow.organiser_id`; `follow.series_id`; `outbound_click.member_id` ("Set to null when the member is deleted; the count stays"); `outbound_click.channel`; `outbound_click.ref_code`; `going_alone.event_id` (public as a count of 2 or more, never names); `rsvp.event_id` (the host as a count); `attendance.event_id`; `attendance.method`; `notice.kind`; `reel_save.reel_id` | Until the person removes it or deletes the account; a click keeps its count without the member |
| App activity > App interactions (views, counted for everyone) | Yes | No | Required (there is no switch) | Analytics (numbers for hosts, as totals) | `view_log.kind`; `view_log.target_id`; `view_log.viewer` (a code that changes each day; its salt, `view_salt.salt`, is deleted when the day is over); `view_log.source`. No row names the account | No end date |
| App activity > In-app search history | Yes | No | Required (there is no switch) | App functionality, Analytics | `search_log.text` (phone numbers and email addresses removed); `search_log.results`; `search_log.opened_event_id`. No account on the row. After a yes to usage data the same text goes to PostHog under the member id | 1 year on our server; at PostHog, the project's retention |
| Financial info > Purchase history (the answer to "Did you book?") | Yes, a yes or no per event only | No | Optional (the person can leave it unanswered) | App functionality, Analytics (attribution counts for hosts) | `booking_answer.event_id`; `booking_answer.is_booked` ("Their word, never proof of a payment"). No price, order or payment detail: tickets are bought on the host's page | Until the account is deleted; the person can change it until the event starts |
| App activity > Other user-generated content (reviews) | Yes | No | Optional (the person chooses to write one) | App functionality | `review.rating`; `review.newcomer_friendly`; `review.was_welcomed`; `review.would_return`; `review.body` ("Up to 500 characters"); `review.state`. Visible reviews are public with the first name only | Until the person removes the event from their passport or deletes the account |
| App activity > App interactions (usage analytics and screen recordings) | Yes, only after a yes to usage data | No (PostHog processes it for us) | Optional | Analytics | Third parties: PostHog. Under the member id: screens by route pattern, taps by button name, app opens and the typed events in `src/analytics/events.ts`, with event, host and reel ids. Answers to a survey shown in the app. Recordings of the screen, with every text, picture and web view hidden on the phone before they are sent. Google's list has no type for a recording; it shows how a person uses the app, so it goes here. The phone's model, system, language and time zone go along with each event (`src/analytics/posthog.ts`) | Set by the PostHog project; owner records the retention. Not deleted with the account |
| App info and performance > Crash logs, Diagnostics | Yes, only after a yes to usage data | No (Sentry processes it for us) | Optional | Analytics, App functionality | Third parties: Sentry. Crash reports, and speed timings for one screen load in ten. `sendDefaultPii: false`, scrubbed, no user, no request queries, no screenshots, no replay (`src/analytics/sentry.ts`, `scrub.ts`) | Set by the Sentry project; owner records the retention |
| Device or other IDs (push token) | Yes | Yes, with Expo (push service) and Google FCM behind it | Optional (the person can refuse the notification permission) | App functionality | `device.expo_token`; `device.platform`; `device.session_id`; `notice.push_state`; Third parties: Expo and Google FCM "The device's push token and a generic title and body with the notice kind and two ids" | Until sign-out, deletion or `DeviceNotRegistered` |
| Device or other IDs (PostHog's id for this install) | Yes, only after a yes to usage data | No (PostHog processes it for us) | Optional | Analytics | Third parties: PostHog. A random id the SDK makes, keeps on the phone and sends to PostHog. It is not the advertising ID | On the phone until sign-out; at PostHog, the project's retention |
| Consent record | Yes | No | Required | Account management, Fraud prevention, security and compliance | `consent_record.notice_version`; `consent_record.given_at` | 1 year after the account ends, under a number that does not name the person |

## Not from the app

`outbound_click.anon_id` is a random id from a cookie scoped to `/go` on the public website. The app never sets or sends it (app clicks carry `outbound_click.member_id` instead), so it is not part of this form. The privacy notice covers it under "On the website".

## Data held from earlier versions, no longer collected

An earlier version of the app asked for a gender, a profile photo and an Instagram or LinkedIn handle on the profile. The guide app asks for none of them there (the optional Instagram name on "I'm coming" is a row above). What a person gave then is kept until they delete the account, as the notice says: `member_private.gender`, `member_private.group_kind_pref` and `member_private.photo_key` (the file under `photos/` in the object store). The handle and ticket tables went with go-together and are no longer created. Because a new install never sends these, the form does not tick Photos or Other info. Before the public launch no real member used the earlier builds outside the closed test, so the owner may leave them unticked; if any closed-test account still holds a photo, ticking Photos as "collected" is the safer reading.

## Data types not collected

| Play type | Answer | Why |
| --- | --- | --- |
| Email address, Address, Race and ethnicity, Political or religious beliefs, Sexual orientation | Not collected | No column holds them |
| Financial info other than the answer above (payment info, credit score), Health and fitness | Not collected | Tickets are bought on the host's page, which opens in the phone's browser tab. The app sees nothing typed or paid there |
| Contacts, Calendar | Not collected | No permission asked |
| Photos, Audio, Camera, Videos | Not collected | No screen opens the picker or the camera, and the build asks for no camera or microphone permission (`permissions.md`). Reels are Instagram embeds that the phone loads from Instagram. A screen recording has its pictures hidden before it leaves the phone |
| Web browsing history | Not collected | No column holds it. A page the app opens in the browser is not followed |
| Advertising ID | Not collected | No advertising SDK |

## Deletion and PostHog

Google Play asks that deleting an account also deletes its data. Its account deletion page (https://support.google.com/googleplay/android-developer/answer/13327111) says "you must also delete the user data associated with that app account", counts everything the Data safety form declares as collected, and says of a service provider that you should "request the service provider to do the same". It allows keeping data for "legitimate reasons such as security, fraud prevention or regulatory compliance", which does not describe usage analytics. Apple asks for the same (`app-store/privacy-labels.md`, note 4).

On 2026-12-23 the owner chose not to delete PostHog data automatically. So today:

- Deleting an account deletes the location and everything else we hold under the account. PostHog keeps that person's events and recordings under the member id.
- The privacy notice says so, and says to write to the grievance officer to have it removed. `docs/technical/runbook.md` has the steps.
- The page at `/delete-account` and the app's delete screen say both. Their lists come from `packages/contract/app/deletion.ts`.

The form has to describe this and not the rule. The User IDs, App interactions, search history, approximate location and Device ID rows are collected and stay at PostHog after deletion, so never write in the form, or in an answer to a reviewer, that deleting the account deletes all data. Before the form goes in, the owner does one of two things:

1. Have the server ask PostHog to delete the person when an account is erased. This meets the rule and makes the answers above plain. It is the better choice.
2. Keep the decision and accept that a Play or App Store reviewer can refuse the app over it.

## Notes the owner needs

1. Phone, name, push token and the retention answers are the ones Google reviewers look at. Each is a row above with its source line; if the data map changes, change this file first.
2. Meta, Expo, Google FCM and the host (for the details the member chose to share) are declared as sharing, because the data map and the privacy notice name them as receiving the data. Google's definition excludes a service provider that only processes data for us, so a stricter reading could mark Meta, Expo and FCM "not shared". Declaring sharing is the safer answer. The host is a separate party, so the name, phone and Instagram rows stay "shared" whatever reading is chosen.
3. Sentry and PostHog are marked "not shared" because they only process for us and run only after consent. Google's definition of sharing leaves out a service provider. Their retention is set in their own consoles and is not in the data map: the owner fills it in before submitting.
4. Data that stays after account deletion, as the privacy notice says: the consent record (1 year, under a number that does not name the person), booking-link counts without the member, the ban hash, and Litestream copies of rows that age out within 7 days. The operator's own action rows stay for 1 year under the same number. Views and searches also stay, because no row says whose they were. Usage data at PostHog stays too, under the member id. The deletion page lists all of these but the backups; "Deletion and PostHog" above has the open decision.
5. If the columns of `going_alone` or its 24 hour window change before release, change the data map, this file and `app-store/privacy-labels.md` together.
6. The form is entered in Play Console by hand. Nothing here submits it. The release gate item "Data safety matches `docs/technical/data-map.md`" is ticked only after the owner has entered this form and re-read it against the data map on the release commit.
