# Turnout mobile: what to do next

Status: written 2026-12-09, after the first round of testing on the owner's iPhone and Android phone.
Pick it up from here. Each item lists the work, what it needs from the owner, and the order to do it in.

Rule for the order: make what exists reliable and easy to test before building anything new. The flows
are all built. Whether people actually turn up and meet is the open question, and only real users can
answer it.

## 1. Finish the open work

About a day of engineering. Needs from the owner: a look at the glass build on the iPhone.

| Item | State on 2026-12-09 | Next step |
|---|---|---|
| #86 Liquid Glass on iOS 26 | Draft, based on main. #88 (plan bar above the tab bar, area pills no longer move the list) is merged into it | The owner checks it on the iPhone, then take it out of draft and merge to main |
| #87 three fixes (Go sheet navigation after close, Meet haptic after success, Blocked screen read state) | Open, based on #86 | Retarget to main after #86 merges, then merge |
| Codex task A: session refresh race, sign-in code guards, delete-code resend | Stopped on the Codex usage limit, edits uncommitted in the `t3/fix-session-otp-races` worktree | Resume. The refresh race matters most: two refreshes at once read as token reuse and sign the member out everywhere |
| Codex task B: report target, ticket upload retry on 429, saved report drafts, per-person status after the show | Stopped on the usage limit, branch `t3/fix-report-ticket-retry-drafts` | Resume after A |

## 2. Test builds that do not depend on the dev VM

Needs decisions from the owner. This is the change that does the most for testing.

Today a phone works only while the dev VM runs the seeded server, which stops every 2 hours. The iPhone
build is signed with a free Personal Team and stops opening after 7 days. Each build fights the Mac's
load or the VM's disk.

The fix:

- A staging server that stays up (`staging.<domain>`, see `docs/deploy.md`).
- EAS builds sent to the phones: TestFlight for iPhone, the Play internal track for Android. The
  profiles already exist in `apps/mobile/eas.json`.
- EAS Update, so JS-only changes reach the phones in minutes without a rebuild.

Decisions for the owner:

- [ ] Which host runs staging. This is the "Host slot" row in `mobile-accounts.md`, still `pending: user`.
- [ ] The domain and DNS for `staging.<domain>`.
- [ ] Join the Apple Developer Program ($99 a year). `mobile-accounts.md` says "no account in v1, enroll
      at least 3 weeks before an iOS release". Testing on iPhone now is the reason to do it earlier.
- [ ] Confirm the Expo organisation and the Play Console account are active. Both rows are still
      `pending: user`.

## 3. Push notifications on iPhone

Needs the Apple account from item 2.

The server sends push to Android (FCM) only. The flow runs on timed nudges: the T-24h reminder, the
reveal at T-3h, the meeting point, the after-show check. Without push, an iPhone member has to open the
app at the right moment.

- [ ] Owner: create an APNs key in the Apple account and give it to EAS credentials and the host.
- Engineering: server sender for APNs (or FCM for both platforms), the iOS entitlement, and a device test.

## 4. Walk every flow on both phones

About a day. Needs the owner for about an hour, to answer what is a bug and what is intended.

Every flow with the seeded test numbers: onboarding, ticket upload and check, joining a show, the reveal,
meeting, after the show, reports, and suspended, stopped and banned accounts. Light and dark, the largest
text size, VoiceOver and TalkBack. Each break becomes an issue.

Already known, from the Codex review:

- The sign-in code and Paste row at the largest text sizes.
- VoiceOver does not announce errors.
- List images are recycled by position, not keyed by URL.

## 5. Scheduled

- Around 2026-12-16: move to the Expo 58.1 patch set once it passes the 14-day `minimumReleaseAge`.
  Then drop `continue-on-error` from the expo-doctor and `expo install --check` steps in `ci.yml`.
- Watch the Maestro plan bar flow on iOS 26: the bottom accessory draws the bar twice, once per placement.

## Then: a real show

A build for 10 to 20 people in Hyderabad, for one real show. That needs items 2 and 3, the WhatsApp
sender for sign-in codes (`mobile-accounts.md`), and someone working the admin queue that night.
