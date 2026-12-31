# Data map

What Turnout stores about people, why, where, who can see it and for how long. One row per column of every
table about people in `src/social/`. `test/socialSchema.test.ts` reads `PRAGMA table_info` for each social table
and fails when a column is missing from this file or listed here but gone from the schema. It covers the
tables below; each later milestone adds its tables here in the same commit.

Go-together is parked (`AGENTS.md`, "Parked: go-together"). Its tables (`social_handle`, `start_override`, `plan`,
`ticket_proof`, `show_group`, `group_member`, `message`, `thread_presence`, `downvote`, `met_edge`, `feedback_close`
and `report`) are no longer created, and their rows here moved to the `archive/go-together` tag. A database made
before step 0 still holds them until the baseline step drops them.

"Where" is the SQLite file on the server host (`DB_PATH`), or the object store (`FILES_DIR` or the S3 bucket).
"Who sees it" lists people and systems. The operator is the single owner of the service. Co-members are the
other people in a group.

## Tables

### `member`

The tombstone. Nothing personal: erasing an account deletes `member_private` and keeps this row, so history can point at it.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `member.id` | Random sortable id | Names the person in every other row | Server only; never in a response about someone else | Until deletion, then it stays as the tombstone id |
| `member.state` | `active`, `suspended`, `stopped`, `banned` or `deleted` | Decides whether the person can sign in and be grouped | The member (their own state), the operator | Kept on the tombstone |
| `member.state_reason` | Short reason code (`operator`, `downvote_stop`, or `self`, `request` or `ban` on a tombstone) | Audit of why the state changed | The operator | Kept on the tombstone |
| `member.created_at` | Row creation time | Audit | Operator | Kept on the tombstone |
| `member.deleted_at` | When the account was erased; set exactly when the state is `deleted` | Marks the tombstone | Operator | Kept on the tombstone |

### `member_private`

Everything personal about a member, one row per live account. Erasure deletes the row.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `member_private.member_id` | Owner | Links the row to a member | Server | Until deletion |
| `member_private.phone` | Phone number, E.164 | The sign-in identity and where the code is sent | The member, the operator; an event's host only when the member agreed (`rsvp.shared_at`). Never a co-member | Until deletion |
| `member_private.first_name` | First name, the only profile field the guide app asks for | Shown with the member's public reviews; shown to a group from three hours before the show (go-together, parked) | The member; co-members from T-3h; operator; an event's host only when the member asked (`going_alone.tell_host`) or agreed (`rsvp.shared_at`) | Until deletion |
| `member_private.gender` | `woman`, `man` or `non_binary` | Women-only groups and the mix cap | The member, operator. Never shown to co-members | Until deletion |
| `member_private.group_kind_pref` | `open` or `women_only` | Which groups the person can join | The member, operator | Until deletion |
| `member_private.photo_key` | Key of the photo in the object store | Co-members see a face from T-3h | Server; the file goes only to the owner, the operator and co-members from T-3h through a 5 minute link | Until deletion or replacement |

### `auth_session`

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `auth_session.id` | Session id, carried in the access token as `sid` | Names one signed-in device | Server | Until expiry or sign-out, plus 7 days if revoked or rotated |
| `auth_session.member_id` | Owner | Links the session to a member | Server | Same |
| `auth_session.refresh_hash` | SHA-256 of the refresh token | Lets a refresh token be checked without storing it | Server only | Same |
| `auth_session.created_at` | Sign-in time | Audit | Server | Same |
| `auth_session.last_used_at` | Last refresh | Sliding 30-day expiry | Server | Same |
| `auth_session.expires_at` | When the refresh token stops working | Sliding expiry | Server | Same |
| `auth_session.revoked_at` | Sign-out or reuse revocation time | Stops the session at once | Server | Same |
| `auth_session.replaced_by` | The session that took over on rotation | Recognises reuse of an old token | Server | Same |
| `auth_session.replaced_at` | When it was rotated | Reuse detection and the sweep | Server | Same |
| `auth_session.used_at` | First time an access token from the session was accepted | Closes the refresh grace once the new pair is in use | Server | Same |
| `auth_session.chain_started_at` | Sign-in time that started the refresh chain, carried through rotation | Ends the chain 90 days after sign-in | Server | Same |

### `otp_challenge`

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `otp_challenge.id` | Challenge id | The app names the challenge when it verifies | The requester | 1 day |
| `otp_challenge.phone_hash` | Keyed hash of the phone | Ties a code to a number without storing the number | Server only | 1 day |
| `otp_challenge.purpose` | `sign_in` or `delete_account` | A sign-in code cannot delete an account | Server | 1 day |
| `otp_challenge.code_hmac` | Keyed hash of challenge id plus code | Checks the code without storing it | Server only | 1 day |
| `otp_challenge.attempts` | Wrong guesses so far | Stops guessing (5 allowed) | Server | 1 day |
| `otp_challenge.created_at` | Request time | Expiry and rate limits | Server | 1 day |
| `otp_challenge.expires_at` | Ten minutes after creation | Codes are short lived | Server | 1 day |
| `otp_challenge.consumed_at` | When a code was used | A code works once | Server | 1 day |
| `otp_challenge.voided_at` | When a newer code was sent, "I did not request this" was pressed, or attempts ran out | Only the latest code works | Server | 1 day |
| `otp_challenge.wamid` | WhatsApp message id | Matches the delivery webhook to the challenge | Server, Meta | 1 day |
| `otp_challenge.delivery_state` | Where the message got to | Shows the person whether the code arrived | The requester (mapped), operator | 1 day |
| `otp_challenge.delivery_error_code` | Meta error code on failure | Spend and delivery alerts | Operator | 1 day |

### `otp_early_status`

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `otp_early_status.wamid` | WhatsApp message id a status came in for before the send answer named it | Applies the status once the challenge has its message id | Server, Meta | Until claimed, at most 1 day |
| `otp_early_status.delivery_state` | Furthest status reported so far | Same | Server | Same |
| `otp_early_status.delivery_error_code` | Meta error code, if any | Same | Server | Same |
| `otp_early_status.received_at` | When it came in | Drops an unclaimed row after a day | Server | Same |

### `consent_record`

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `consent_record.id` | Row id | Primary key | Server | 1 year after the account ends |
| `consent_record.member_id` | Owner, or the tombstone id after deletion | Proof of what was agreed | Server, operator | 1 year after the account ends |
| `consent_record.notice_version` | Version of the privacy notice accepted | Proves which text the person saw | The member, operator | 1 year after the account ends |
| `consent_record.purpose` | What the consent is for | Separates consents if more are added | Operator | 1 year after the account ends |
| `consent_record.given_at` | When it was given | Proof | The member, operator | 1 year after the account ends |
| `consent_record.withdrawn_at` | When it was withdrawn | Proof | The member, operator | 1 year after the account ends |

### `rate_bucket`

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `rate_bucket.bucket_key` | Keyed hash of a scope and a subject (a phone, an IP, a member) | Counts requests without storing the subject | Server only | One window |
| `rate_bucket.window_start` | Start of the window, epoch seconds | Fixed-window counting | Server | One window |
| `rate_bucket.window_seconds` | Length of the window | Tells the sweep when the row is dead | Server | One window; the `otp:sends` counter rows are kept 62 days for the monthly spend alert. Other kinds of row use the same table (see "Other rows in `rate_bucket`") |
| `rate_bucket.count` | Requests in the window | The limit check | Server | One window |

### `device`

A phone that can get push notices.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `device.id` | Device id (ULID) | Names the device when the app removes it | The member | Until sign-out, deletion or `DeviceNotRegistered` |
| `device.member_id` | Owner | Where a push goes | Server | Same |
| `device.session_id` | The sign-in that registered it | Sign-out removes the device, and deleting the session deletes it (cascade) | Server | Same |
| `device.expo_token` | The Expo push token | The address Expo sends a push to | Server, Expo | Same |
| `device.platform` | `android` or `ios` | Only platforms in `PUSH_PLATFORMS` are sent to | Server | Same |
| `device.created_at` | When it was registered | Audit | Server | Same |
| `device.last_seen_at` | When the app last registered it | Drops stale tokens | Server | Same |
| `device.disabled_at` | When Expo said the token is gone | Stops sends to it | Server | Same |

### `notice`

An in-app notice. The push, if any, carries only the kind and ids: the notice, the plan and, for a guide notice, the event.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `notice.id` | Notice id (ULID) | The app pages on it | The member | 30 days |
| `notice.member_id` | Who it is for | Lists the person's notices | The member | 30 days |
| `notice.kind` | What happened, from a fixed list | The app picks the screen and the text from it | The member | 30 days |
| `notice.plan_id` | The plan it is about | The app opens the plan | The member | 30 days |
| `notice.group_id` | The group it is about | Loss notices name the group and the kind only | The member | 30 days |
| `notice.event_id` | The event a guide notice is about (a reminder, a change, an event called off, a new date, a review request, a host reply) | The app opens the event | The member | 30 days |
| `notice.detail` | For `event_changed` only: the start and the place the member had before, and whether the event is on again. Facts of the event. Null for every other kind | The event page says what moved. Never in a push | The member | 30 days |
| `notice.dedupe_key` | One key per milestone | The same milestone never makes a second notice | Server | 30 days |
| `notice.created_at` | When it was made | Ordering and the stale rule | The member | 30 days |
| `notice.read_at` | When the app marked it read | Unread badge | The member | 30 days |
| `notice.stale_after` | When a push for it stops being useful | Past it the notice is listed but not pushed | Server | 30 days |
| `notice.push_state` | `pending`, `sending`, `sent`, `stale`, `no_device` or `not_sent` | Sends each push once | Server, operator | 30 days |
| `notice.claimed_at` | When a ticker pass took the notice to send it; also the claim's token | Stops a second pass sending it again while the first is still at it, and a late answer from changing a newer claim | Server | 30 days |
| `notice.pushed_at` | When the push was handed to Expo | Audit | Server | 30 days |
| `notice.retry_at` | When a push that got no ticket may be tried again | Backs off a failing send | Server | 30 days |

### `push_delivery`

One push to one device: the Expo ticket and, later, its receipt.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `push_delivery.id` | Row id (ULID) | Primary key | Server | 30 days |
| `push_delivery.notice_id` | The notice sent | Links the push to a notice | Server | 30 days |
| `push_delivery.device_id` | The device sent to | Links the push to a device | Server | 30 days |
| `push_delivery.expo_ticket_id` | Expo's ticket id | Asks Expo for the receipt about 15 minutes later | Server, Expo | 30 days |
| `push_delivery.state` | `ticketed`, `delivered`, `failed` or `device_gone` | Tracks the send | Server, operator | 30 days |
| `push_delivery.error_code` | Expo's error code | Failed notices in the admin | Operator | 30 days |
| `push_delivery.created_at` | When the push was sent | Waits for the receipt delay | Server | 30 days |
| `push_delivery.receipt_checked_at` | When the receipt was read | Reads each receipt once | Server | 30 days |

### `operator_action`

Every write the operator makes. `detail` holds codes and ids, never free text about a person.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `operator_action.id` | Row id (ULID) | Primary key | Operator | 1 year |
| `operator_action.action` | What was done, for example `handle_approved`, `member_ban` or `member_erase_request` (the operator erased an account the member asked for out of the app) | Audit | Operator | 1 year |
| `operator_action.subject_kind` | What kind of thing it was done to | Audit | Operator | 1 year |
| `operator_action.subject_id` | The id of that thing; for a member it is the tombstone id after the account ends | Audit | Operator | 1 year |
| `operator_action.detail` | A small JSON object of codes | Audit | Operator | 1 year |
| `operator_action.created_at` | When | Audit | Operator | 1 year |

### `scheduler_lease`

Which process runs the ticker.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `scheduler_lease.name` | Lease name (`ticker`) | One lease per job | Server, `/health` | Overwritten each tick |
| `scheduler_lease.holder` | Process that holds it | Only one process ticks | Server | Overwritten each tick |
| `scheduler_lease.expires_at` | When the lease lapses | Another process can take over after it | Server, `/health` | Overwritten each tick |
| `scheduler_lease.last_tick_at` | When a pass last finished | `/health` shows the age | Server, `/health` | Overwritten each tick |

### `ticker_step`

When each ticker step last succeeded and last failed. Holds no member data.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `ticker_step.step` | Step name (`tick`, `push`, `housekeeping` and the others) | One row per step | Server, `/health` | Overwritten each tick |
| `ticker_step.ok_at` | When the step last succeeded | `/health` fails when the `tick` step has not succeeded lately | Server, `/health` | Overwritten each tick |
| `ticker_step.failed_at` | When the step last failed | `/health` shows it | Server, `/health` | Overwritten each tick |

### `alert_sent`

An operator alert already sent, so each fires once. The key holds a member id, so it never goes into the message.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `alert_sent.alert_key` | What the alert was about, for example `handle_due:<member id>:<show id>:<time the handle was submitted>` | Stops a repeat | Server | 30 days |
| `alert_sent.sent_at` | When the send call returned. A row is written only then, so an alert that was lost is sent again | Audit and the sweep | Server | 30 days |

### `ban`

Keyed hash only. It holds no user id, and the phone cannot be read back from it.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `ban.phone_hash` | HMAC-SHA256 of the E.164 number with `BAN_PEPPER` | Refuses a banned number at sign-in and stops a stopped person making a second account | Server | Until the operator lifts it |
| `ban.reason` | `report_upheld`, `downvote_stop` or `operator` | Only the first and last refuse a sign-in | Operator | Same |
| `ban.created_at` | When it was written | Audit | Operator | Same |

### `ban_pepper_check`

One row. It holds a keyed fingerprint of the ban pepper, not the pepper, and no person.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `ban_pepper_check.id` | Always 1 | One row | Server | Kept |
| `ban_pepper_check.fingerprint` | HMAC-SHA256 of a fixed text with `BAN_PEPPER` | The admin compares its own pepper to this, so a ban made there matches the app's hashes | Server, operator | Overwritten at each app start |
| `ban_pepper_check.written_at` | When the app last wrote it | Audit | Server | Same |

### `reel`

A short video that already lives on Instagram, linked to one show. It holds the link's shortcode only, never the video, and no person.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `reel.id` | ULID | Feed order and the page cursor | Signed-in members | Kept |
| `reel.event_id` | The event | The feed shows a reel only while its event is listed and still to come | Signed-in members | Kept |
| `reel.source` | Always `instagram` | Where the shortcode points | Server | Kept |
| `reel.shortcode` | The Instagram post's shortcode | The app embeds the post from it | Signed-in members | Kept |
| `reel.created_at` | When the operator added it | Audit | Operator | Kept |
| `reel.unpublished_at` | When the operator took it out of the feed | An unpublished reel is not shown and cannot be saved | Operator | Kept |

### `reel_save`

A member's like on a reel, kept as a save.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `reel_save.member_id` | The member | Shows the member their own saves | The member; the operator sees only a count per reel | Until the member removes it or is deleted |
| `reel_save.reel_id` | The reel | Same | Same | Same |
| `reel_save.created_at` | When it was saved | Order | Server | Same |

### `event_save`

A member's saved event. It drives the reminder before the event. With `going_alone`, `rsvp` and a yes in `booking_answer` it also says who to tell when the event moves or is called off.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `event_save.member_id` | The member | Shows the member their own saves and sends the reminder | The member | Until the member removes it or is deleted |
| `event_save.event_id` | The event | Same | The member | Same |
| `event_save.created_at` | When it was saved | Audit; a save made inside the reminder window gets no reminder | The member | Same |
| `event_save.reminded_at` | When the reminder notice was written, or the save time when it was made inside the window | The ticker writes one reminder per save and reads only saves still waiting | Server | Same |

### `going_alone`

"I'm going alone" on an event. The public sees only a count, and only from 2 members up. With `tell_host` the member's first name (from `member_private.first_name`) is shown to the operator on the admin's Coming alone page, from 24 hours before the event until it ends, to pass to the host's team for that event only.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `going_alone.member_id` | The member | Shows the member their own mark; counted on the event page | The member; the public as a count of 2 or more; the operator as a first name when `tell_host` is 1, from 24 h before the event until it ends | Until the event ends (the ticker deletes the rows), the member takes it back, or the member is deleted |
| `going_alone.event_id` | The event | Same | Same | Same |
| `going_alone.tell_host` | 1 when the member asked us to tell the host their first name, else 0 (default) | The host can greet someone who came alone | The member; the operator | Same |
| `going_alone.created_at` | When it was marked | Order on the admin page | Server | Same |

### `follow`

A member follows one organiser or one series. It drives the notice for a new date.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `follow.member_id` | The member | Shows the member what they follow and sends the new-date notice | The member | Until the member unfollows or is deleted |
| `follow.organiser_id` | The organiser, or null for a series follow | Same | The member | Same |
| `follow.series_id` | The series, or null for an organiser follow | Same | The member | Same |
| `follow.created_at` | When they followed | Only events created after the follow, and in the last 30 days, count as new | The member | Same |

### `outbound_click`

One opened booking link, from the public site's `/go/<event>` or from the app. Attribution: the day-90 measure and the basis of host billing. Bots, prefetches, links that another site loads as an image, with fetch or in a frame, requests with no browser name and the accounts in `STATS_EXCLUDED_MEMBERS` get their normal answer and leave no row. So does a click once the event is over, and one past the limit: 100 a day for one event from one address on the site, and 60 an hour for one member in the app. The link we send people to carries `utm_source=turnout` and `utm_medium=referral`, and nothing about the person.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `outbound_click.id` | Click id (ULID) | Row identity | Server | Kept |
| `outbound_click.event_id` | The event whose link was opened | Counts per event | Operator, as counts | Kept |
| `outbound_click.member_id` | The signed-in member, for an app click | Ties a click to "Did you book?" and the later "did you go?", which goes to members who opened the booking link, saved the event or said they went | Server | Set to null when the member is deleted; the count stays |
| `outbound_click.anon_id` | A random id from a cookie scoped to `/go`, for a web click | Tells repeat clicks apart without knowing who anyone is | Server | Kept |
| `outbound_click.channel` | `web` or `app` | Where the click came from | Operator | Kept |
| `outbound_click.ref_code` | A short code carried on the link (a partner or a campaign) | Attribution | Operator | Kept |
| `outbound_click.at` | When. The request log line of an app click names no member, so after an erase the two cannot be joined | Counts per period | Operator | Kept |

### `member_location`

The last place a member's phone gave us, one row per member (`src/social/stats.ts`). It exists only for a member who allowed location in the app and on the phone. The app sends its place at most once an hour while it is open, and the server rounds what it gets again. Each new place replaces the one before, so there is no history.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `member_location.member_id` | The member | One row per member | Server | Until the member turns location off and next opens the app (`DELETE /me/location`), or is deleted |
| `member_location.lat` | Latitude, rounded to three decimals, about 110 m | Finds the area | Server. No route and no admin page reads it back | Same |
| `member_location.lng` | Longitude, rounded the same way | Same | Same | Same |
| `member_location.accuracy_m` | The phone's own estimate in metres, or null | Tells an approximate place from a precise one | Server | Same |
| `member_location.area` | The nearest area we name, `other` for Hyderabad away from all of them, or `outside` | Copied to the member's views and searches, so we see which areas people use Turnout in | The member; the operator, only as counts of people and searches per area | Same |
| `member_location.at` | When the place came in | Audit | Server | Same |

### `view_log`

Who looked at what, counted for everyone, whatever they answered about usage data. One row per day in India, thing, viewer and where they came from. No row names a member. Rows come from the app (`POST /stats`) and from the event and host pages the site serves. Known bots, prefetches, pages that another site loads as an image, with fetch or in a frame, and the accounts in `STATS_EXCLUDED_MEMBERS` are not counted. Only what we show counts: a listed event, a host's link the host has, a reel that is not taken down. One address counts at most 100 times a day for one page of the site, and one member at most 20 times a day for one thing in the app.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `view_log.day` | The day in India, not the time | People are counted once a day | The operator, as counts; a host, as totals the operator sends | Kept, with no end date |
| `view_log.kind` | `event`, `host`, `reel_seen`, `reel_watched`, `host_website` or `host_instagram` | What was opened, watched or followed out to the host's own page | Same | Same |
| `view_log.target_id` | The event, organiser or reel | Counts per event and per host | Same | Same |
| `view_log.viewer` | A code for one person for one day: a hash of that day's salt with the member id, or with the IP address and browser name on the site | Tells two people from one person twice | Server | Same. While the salt exists the server can work out whose code it is, and after that a row that names a member can still be matched to it; see `view_salt` |
| `view_log.source` | `home`, `search`, `reel`, `event`, `host`, `saved`, `picks`, `place`, `link`, `notice` or `site` | Where the person came from | The operator and hosts, as counts | Same |
| `view_log.viewer_area` | The area of the member's last location, or null. Always null for the site | Which areas a host's visitors use Turnout in | The operator, as counts. The host page in the admin leaves out an area with fewer than 10 visits (one person on one day is one visit) | Same |
| `view_log.n` | How many times that day | Opens, next to people | The operator and hosts, as counts | Same |

### `view_salt`

The random value behind today's viewer codes.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `view_salt.day` | The day in India | One salt per day | Server | Deleted within about 30 seconds of the day's end by the ticker, or by the first view of the next day. A backup made that day keeps it 7 more days; see "Backups" |
| `view_salt.salt` | 32 random bytes | Without it a code in `view_log` cannot be worked out from a member id or an address. It can still be matched through other rows: an `outbound_click` of a member on that event and day, when the event had one viewer, gives that member's code, and the code gives what else they opened that day | Server only | Same |

### `search_log`

What people typed in search, in the app and on the site's map. No member, phone or address is on the row, and the request log line of `POST /stats` has no member either, so the two cannot be joined by time. While a person types, the client sends the same row again, so the last version is kept.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `search_log.id` | A random id the client makes per search | Joins the versions of one search | Server | 1 year |
| `search_log.at` | The hour in India in which the first version came in, not the time | Counts per period, and the sweep | The operator | 1 year |
| `search_log.text` | The words, up to 100 characters. Phone numbers and email addresses are taken out before the row is written, and so is any other run of 10 or more digits, in any script | Shows what people look for and what we do not have | The operator, on the admin's Searches page. A name typed into the box stays in it | 1 year |
| `search_log.results` | How many events matched, all of them and not only the ones shown. A list of closest matches counts as 0 | Finds the gaps | The operator | 1 year |
| `search_log.place` | `app` or `map` | Where it was typed | The operator | 1 year |
| `search_log.searcher_area` | The area of the member's last location, or null. Always null for the map | Where a gap is | The operator | 1 year |
| `search_log.opened_event_id` | The event opened from the results, or null | Shows whether the search helped, on the admin's Searches page. When that event had one viewer from search on the day, it ties the words to that viewer's code; see `view_salt` | The operator | 1 year |

### `booking_answer`

A member's own answer to "Did you book?", asked after they open a booking link in the app. Their word, never proof of a payment: the ticket site tells us nothing.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `booking_answer.member_id` | The member | Shows the member their own answer and stops us asking twice | The member | Until the member is deleted |
| `booking_answer.event_id` | The event | Counts per event | The member; the operator, as counts | Same |
| `booking_answer.is_booked` | 1 for "Yes, I booked", 0 for "Not yet" or a yes taken back | Attribution: how many of the people we sent say they booked | The member; the operator, as counts | Same; a later answer replaces it |
| `booking_answer.answered_at` | When they answered | We ask again only after a newer tap on Book | Server | Same |

### `rsvp`

"I'm coming" to an event whose host has no booking page. Our own list: the host has confirmed nothing. The operator sees counts on the admin's Leads page. When a host wants the list, the operator writes the message there, and it holds the first name, phone number (both from `member_private`) and Instagram name of the members who agreed, and nobody else. Each hand-over is an `operator_action` row with a count and no names.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `rsvp.member_id` | The member | Shows the member their own answer; through it, the name and number of a member who agreed | The member; the operator and that event's host as a count, and as a name and number only with `shared_at` set, until the event starts | Until the member takes it back (after a hand-over, until they are deleted) or is deleted |
| `rsvp.event_id` | The event | The list and the counts are per event | The member; the operator and the host, as counts | Same |
| `rsvp.instagram` | The Instagram name the member typed for this host, or null | The host can tell who is writing to them | The member; that event's host, only with `shared_at` set | Until the event starts (the ticker clears it) or the member stops sharing |
| `rsvp.created_at` | When they said it | Order on the list | Server | Until the member takes it back or is deleted |
| `rsvp.host_id` | The event's host when they answered | An agreement counts only for that host | Server | Same |
| `rsvp.day` | The event's day when they answered | An agreement counts only for that day | Server | Same |
| `rsvp.shared_at` | When the member last agreed that this host may have the details; null means nothing goes to the host | The record of the consent | The member; the operator, as counts | Same; null again when the member stops sharing |
| `rsvp.passed_at` | When the operator first wrote the message for the host | The app tells the member the host has their details | The member; the operator, as counts | Until the member is deleted |
| `rsvp.left_at` | When a member whose details were handed over came off the list | Keeps the fact that the host has the details, if they say they are coming again | Server | Until the member says they are coming again or is deleted |

### `attendance`

"I went": one row per member per event. The app's passport shows a member their own rows (`GET /me/passport`), and they can remove each one. Only a member's own report today (`self_report`); door codes and host marks come later.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `attendance.id` | Attendance id (ULID) | The review points at it | Server | Until the member removes it or is deleted |
| `attendance.event_id` | The event | Which event they went to | The member; the operator | Same |
| `attendance.member_id` | The member | Only someone who went can review | The member; the operator | Same |
| `attendance.method` | `self_report`, `door_code` or `host_marked` | How sure we are that they went | The member; the operator | Same |
| `attendance.at` | When it was recorded | Audit | The member; the operator | Same |

### `review`

A member's review of an event they went to. The public sees visible reviews with the reviewer's first name only. A visible one goes when the member removes the evening from their passport. Hidden and removed reviews stay for moderation and are never shown or counted, so the evening of one cannot be removed in the app.

| Column | What | Why | Who sees it | How long |
| --- | --- | --- | --- | --- |
| `review.id` | Review id (ULID) | Pages and moderation | Anyone, while visible | Until the member removes the evening (visible reviews only) or is deleted |
| `review.event_id` | The event | Reviews attach to the event and roll up to the host | Anyone, while visible | Same |
| `review.member_id` | The reviewer | One review per member per event; the first name is read through it | The member; the operator. Never in a public response | Same |
| `review.attendance_id` | The reviewer's attendance at that event | Only people who went can review (composite foreign key) | Server | Same |
| `review.rating` | 1 to 5 | The event's and host's rating | Anyone, while visible | Same |
| `review.newcomer_friendly` | `yes`, `somewhat` or `no` | The newcomer-friendly share | Anyone, while visible | Same |
| `review.was_welcomed` | Whether someone welcomed them | Helps the next newcomer | Anyone, while visible | Same |
| `review.would_return` | Whether they would go again | Same | Anyone, while visible | Same |
| `review.body` | Up to 500 characters for the next person going alone | Same | Anyone, while visible | Same |
| `review.state` | `visible`, `hidden` or `removed` | Moderation | The member sees their own; the operator | Same |
| `review.host_reply` | The host's one reply, entered by the operator for now | The host's answer | Anyone, while visible | Same |
| `review.host_replied_at` | When the reply was stored | Order and audit | Anyone, while visible | Same |
| `review.created_at` | When it was written | Order | Anyone, while visible | Same |
| `review.updated_at` | When the member last edited it | Audit | The member; the operator | Same |

### Other rows in `rate_bucket`

The table holds more than request counters. The rows below are not limits, and none of them names a person.

- `otp:sends`: a count of sign-in messages sent per IST day, unhashed because it names no one. It feeds the daily cap and the monthly spend alert and is kept 62 days.
- `alert:spend:<month>:<level>`: a marker that the spend alert for that month and level (500, 1,000 and 1,500 INR) has fired. It stops a repeat after a restart and goes with the month's window.
- `sweep:files`: a marker for the last nightly file sweep, so a restart does not sweep twice.
- `stats-batch`: a marker that one batch of a member's counts was written, so the same batch sent again counts once. The key is a keyed hash of the member id and the batch id, and it goes after 7 days.
- `otp:asker`: a marker that one address made one sign-in challenge, so a repeat of the request gets the same challenge only from there. The key is a keyed hash of both, and it goes with the next sweep after half a minute.
- `host-read:ip`, `host-send:ip`: keyed hashes of the internet address a post was read for or sent from, for an hour and an India day. `host-read:all` and `host-send:all` count everybody together.

## Not about members

These tables hold the show catalog and the sync's bookkeeping. They hold no member data, and a member row never points into them except through the show id on `reel` and `reel_save`. The columns are not listed one by one here, because `test/socialSchema.test.ts` checks the social tables above only.

| Table | What it holds | Personal data | How long |
| --- | --- | --- | --- |
| `city` | One row per city we cover: slug, name, timezone, bounding box and centre. Hyderabad only for now | None | Kept |
| `venue` | Venue name, address, area, the one point the map and "near me" use, and how that point was found | None | Kept |
| `source` | One row per feed: its key, kind, terms state (`allowed`, `partner`, `restricted`) and whether it is enabled | None | Kept |
| `listing` | One row per occurrence a source printed, as it printed it (`src_*`), and the event it was resolved to | An organiser's or promoter's name as the source printed it (`src_organiser`), which is public listing text | Kept; a listing that drops off its source before it starts is marked delisted, not deleted |
| `event` | One row per show occurrence, made from its primary listing: title, times, venue, price, tickets by name and price, booking link, image link, its host and series, the operator's newcomer note and line on how to find the host, and the event it was merged into | None | Kept; an event with no live listing left is marked delisted, not deleted |
| `tag`, `event_tag` | The tag vocabulary (facet, slug, label), seeded from `src/catalog/tagVocabulary.ts`, and which tags each event has | None | Kept; an event's tags are replaced each sync |
| `organiser` | One row per host: name, slug, Instagram handle, website, partner flag and the newcomer details (what happens when someone comes alone, skill level, what to bring, size, languages, food, alcohol, taking part, and one line on how to find the host, with the venue it is about and when it was last checked). Public on `/o/<slug>`, and the line on the host's event pages | A host's public name and handle, as the host publishes them | Kept |
| `organiser_contact` | How the operator reaches a host: a contact name, phone and email | A host contact's name, phone and email. Never in a public response | Kept until the host asks; a row deletes on its own, and with its organiser |
| `post` | A host's Instagram post that the operator pasted or the daily reader found, a post that somebody sent on `/list-your-event` (its link then ends in `#sent-<code>`), or an ad from Meta's Ad Library (both through Treg, `docs/technical/decisions.md`, 2026-12-29 and 2026-12-30): its link, the host's name, the caption as written, when it was posted, and whether it waits, was approved or was rejected. The admin's To review page reads it; nothing public does | A host's public name or Instagram name, and whatever the caption holds, which is often a host's phone number. An advertiser can be a private person | Kept, with no end date, except a sent one that came to nothing (see `post_sent`). The admin cannot delete one, so a host who asks for theirs to go needs its row, and its `post_event` rows, deleted by hand |
| `post_sent` | What came with a post sent on `/list-your-event`: the code in the address of the private page, how people find the host, and what happens when someone comes alone. The admin's To review page reads it, and so does the private page while the post waits, for whoever has its address. The sender is asked for no phone number and no email | Whatever the sender typed, which can hold a name or a number | With its `post` row. Both are deleted 60 days after they were sent, unless the post was approved or an event was made from it (`deleteUnusedSent`). A sender who asks for an approved one to go needs its `post_sent`, `post_event` and `post` rows deleted by hand |
| `post_event` | Which events were made from which post | None | Kept with its post |
| `instagram_account` | The hosts' Instagram accounts we read: name, when it was added, when it was last read, and why the last try failed. Its name is sent to Treg, and nothing about a member is | A host's public Instagram name | Until the operator removes it. Its posts stay |
| `ad_host` | The advertisers whose ads name Hyderabad: the id and name of the page, the Instagram name when known, one ad's link, the first 160 characters of its words, when it was found and whether the operator said no. Only the admin's To review page reads it | The public name of a business or of a private person, and a phone number when the words hold one | Kept, with no end date, a no included, or its ads would come back. An advertiser who asks for theirs to go needs its row, and its `post` rows, deleted by hand |
| `ad_search` | Our searches of the Ad Library: the words, when each last worked and why it failed. The words are sent to Treg, and nothing about a member is | None | Kept |
| `series` | One row per recurring event: its host, title, rule ("every Saturday, 4 pm"), default venue and state | None | Kept |
| `event_told` | One row per event that someone plans to go to: the start and venue members were last told, whether it is called off, and a new value not told yet. No member and no count of members | None | Until the event is over |
| `raw_payload` | The source's page or JSON for each record, so a parse can be replayed | Whatever the public listing held, which can include an organiser's name | 30 days, except the newest copy for each record |
| `sync_run`, `sync_run_source` | One row per sync and per source: counts, status, error text | None | Kept |
| `edition`, `edition_item` | The weekly picks and collections: address, title, intro, days, state, and for each event its place and the operator's line | None | Kept until the operator deletes a draft |
| `city_place` | Places to go on any day: name, kind, area, point, the operator's lines, the official page, when it was checked, and the photo's key and credit. Public once published | The photographer's name, as they publish it with the photo | Kept until the operator deletes a draft |
| `mute_rule` | The operator's rules that hide shows | None | Kept |

## Logs and alerts

- **Request log.** One JSON line per request to the process output (`LogEntry` in `src/app-api/context.ts`): time, method, route pattern, status, milliseconds, a short SHA-256 of the member id when the caller was signed in (never for `POST /stats`, see `search_log`, nor for `POST /events/:eventId/click`, see `outbound_click`), and an error class name for a failure nobody expected. It never holds a URL with an id, a body, a phone, a handle, a token or a message. The ticker's failure line has the same shape. How long the lines last is the host's log rotation (owner step in `docs/technical/security/masvs-server.md`). `test/appAudit.test.ts` and `test/auth.test.ts` check that no line holds these.
- **What hosts send.** The log lines of `/list-your-event` hold the route pattern, never the code or a field, and the operator alert says only that something came.
- **Proxy.** Caddy writes no access log: `deploy/Caddyfile` has no `log` line. Keep it so, or drop the query first. The address of `GET /api/events` holds what a person searches for (`q`) and, from an app version before 2026-12-24 or another caller, a place to measure from (`lat`, `lng`). The app now measures Near me on the phone and sends no place with the list. When Caddy cannot reach the app it logs that error with the address and the IP in it, so keep the journal short.
- **Alert webhook.** When `OPERATOR_ALERT_WEBHOOK_URL` is set, an operator alert is posted to it as `{ "text": "..." }`. The text names a kind and, at most, a report id or a spend level (cap reached, spend level, code delivery failure, report due, handle review due, counting failed) and never a phone, a name or a member id. Without the setting, or when the webhook fails, the same text goes to the process error output. So whoever runs the webhook (Slack or similar) sees no personal data. The same kind of alert is sent at most once an hour.
- **Errors.** The server sends nothing to Sentry. Only the mobile app has Sentry. A server error is a status and a class name in the request log.

## Backups

The database is copied continuously by Litestream to the replica the host slot gives, for 7 days (`docs/technical/deploy.md`). The replica therefore holds everything in the database, phones included, and must be private to the operator; ask the host for encryption at rest. Every writable handle has `secure_delete` on (`src/utils/openDb.ts`), so a deleted row is overwritten with zeros in the file and later snapshots do not hold it. So a deleted account leaves the replica after the 7 days. There is a rare exception: when SQLite merges two pages of an index, a copy of an indexed value, such as a phone number, can stay in the unused part of a page. Trials with hundreds of erased members left none to two. No query reads it, and it goes when SQLite reuses the space or the operator runs `VACUUM`. The same holds for a location a member removed and for each day's `view_salt`: with a backup from that day, its codes in `view_log` can still be tied to a member id for 7 days after. Restoring a backup brings these rows back. The next ticker pass deletes the old salts. A removed location would stay, because the phone believes it is gone, so empty `member_location` after a restore (`docs/technical/deploy.md`): a phone that still allows location sends its place again. The object store (photos and tickets) is not in the backup. The configuration is in the repo: `deploy/litestream.yml` replicates the production database and `deploy/prestart.sh` restores it when the file is missing. What the repo cannot hold is the bucket: the owner creates it and gives its `LITESTREAM_S3_*` values to `deploy/deploy.sh setup` (`docs/technical/deploy.md`). Until then nothing is replicated.

## Object store

| Prefix | What | Who sees it | How long |
| --- | --- | --- | --- |
| `tickets/<ulid>.<ext>` | Ticket files left from go-together. No row points at them any more | The operator only | Deleted by the next nightly file sweep |
| `places/<slug>-<hash>.jpg` | The photo of a place, from Wikimedia Commons, re-encoded and at most 1280 px | Everyone, at `/place-photos/`, which reaches this prefix only | Until the import replaces it or the operator deletes the draft. The nightly sweep does not look here |
| `photos/<opaque id>.jpg` | The member's profile photo, re-encoded to a 1080 px JPEG without EXIF. The key is a random id, never the member id, so a link to it names no one | See `member_private.photo_key` | Until deletion or replacement |

## Third parties

| Party | What they get | Why |
| --- | --- | --- |
| Meta (WhatsApp Cloud API) | The phone number and the sign-in code | To deliver the code. The app's privacy notice says so |
| Expo (push service) and Google FCM behind it | The device's push token and a generic title and body with the notice kind and two ids. No name, cafe, show title or reason | To wake the app. Only sent to platforms in `PUSH_PLATFORMS`. The Android build turns off the registration that Google's SDK does on the first start (`apps/mobile/config/noMessagingAutoInit.ts`), so Google gets nothing before the app asks for the push token |
| Sentry (from the app only) | Crash reports, and timings for one screen load in ten with the requests it made. `sendDefaultPii: false`, scrubbed, addresses without their query, no user, no screenshots and no replay | Fix crashes and slow screens. Only after the member says yes to usage data |
| PostHog, United States (from the app) | Under the member id: screens by route pattern, taps by the test id of the button, app opens, searches as typed with phones and emails removed, the events, hosts and reels looked at with where from and for how long, the picks opened (which edition and its kind), saves, follows, bookings, "I'm coming", reviews and shares as actions (of a share only which of the three messages it was and, as `named`, whether it had a friend's first name on it and, as `language`, which of three languages the question began in, never the name, its words or who got it), that a time to leave was set or removed (never which time or which event), the area, the phone's model, system, language and time zone, answers to surveys, and recordings of the screen with text, pictures and web views hidden. The request also shows PostHog the phone's IP address. Events ask it not to look up a place from it; recordings, which the native part sends, do not | Find what works and what confuses. Only after the member says yes to usage data. Deleting an account does not delete it there: see below |
| PostHog, United States (from the website, when `POSTHOG_WEB_KEY` is set) | Page views, clicks and the page address, with map search text removed. No cookie, nothing stored in the browser, no person, no recording. PostHog counts people with its own code from the IP address and browser that changes each day | Measure the website. Everyone who opens a page, except an invite (`/i/`), a table of the game (`/table/<number>` and its cards) and the pages under `/list-your-event`, which have no PostHog |
| The host or ticket site, from the member's phone | A tag on the booking link that says the visit came from Turnout. Nothing about the person. They get what the person types there from the person, and Luma shows the host our tag next to the guest | So hosts can see us in their own numbers |
| Instagram (Meta), from the member's phone | The device's IP address and the reels viewed, when the Reels tab loads an embed | Reels are Instagram's own embed; we send Instagram nothing |
| The site that listed an event (District, Communitie, MeraEvents, Lamakaan, Luma and others), from the member's phone | The device's IP address and which picture was asked for, when a card or an event page with a picture comes on screen | The picture is the source's own file. We send nothing about the person. The privacy notice says so |
| OpenFreeMap (`tiles.openfreemap.org`), from the browser of whoever opens `/map` | The IP address, and which map tiles were asked for, which say what part of the city is looked at. After Near me on the website that is the area around the person | The website's map is drawn from its tiles. We send nothing about the person, and their position stays in the browser. The privacy notice says so |

**Names on an invite.** The two first names on an invite are in its link, after the `#`: `https://<host>/i/<event>#to=...&from=...`. A browser does not send that part, so our server never receives them, and they are in no table, log or PostHog event. The app holds the friend's name in the open share sheet only and gives it to the phone's share menu. The page writes the names on the card and keeps nothing. Whoever has the link can read them, and so can the chat app it is sent in.

**PostHog and deletion.** The owner decided on 2026-12-23 that deleting an account does not delete the person's data at PostHog. It stays there under the member id, which after deletion points at nothing but the empty `member` row. The privacy notice says so and says how to ask for removal. `docs/technical/runbook.md` has the steps. PostHog's own retention settings decide how long events and recordings last. Google Play and Apple both ask that deleting an account deletes its data, so this is an open point in `docs/technical/release-gate.md`.
