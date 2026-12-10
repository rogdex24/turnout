# Codebase review, 2026-12-09

Five Codex reviews (gpt-6.2-sol, high effort) of `feat/reels` at `1777400`, one per area, plus web research on current practice. Each item has an ID, the file it starts in, and a status. Update the status in the same commit as the fix.

Status: `open`, `fixed` (with the commit or PR), `decision` (needs the owner, not code), `wontfix` (with the reason).

Research that shaped the fixes:

- Android WebView renderer termination must be handled, or the app can be killed with it: [Handle WebView termination](https://developer.android.com/develop/ui/views/layout/webapps/handle-termination), [WebView memory](https://developer.android.com/develop/ui/views/layout/webapps/manage-webview-memory).
- SQLite as a server database: one writer, short `BEGIN IMMEDIATE` transactions, nothing slow inside them, Litestream for backups ([one writer and many](https://zeroexp.dev/library/sqlite-write-throughput), [Litestream tips](https://litestream.io/tips/)).
- TanStack Query on React Native feeds `onlineManager` from the device's network state ([React Native guide](https://tanstack.com/query/latest/docs/framework/react/react-native)).
- OWASP MASVS: refresh tokens in Keychain or Keystore, verified App Links and Universal Links for sensitive links ([MASWE-0029](https://mas.owasp.org/MASWE/MASVS-PLATFORM/MASWE-0029/)).
- Expo: `runtimeVersion` with fingerprint, `expo-updates` checks never block launch, predictive back via `android.predictiveBackGestureEnabled` ([OTA practices](https://expo.dev/blog/5-ota-update-best-practices-every-mobile-team-should-know)).

## Security (S)

| ID | Issue | Where | Status |
|---|---|---|---|
| S1 | Admin shell proxy resolves `//host/x` to another origin and serves it as the admin | `src/admin/start.ts` | fixed |
| S2 | OTP global cap charged before delivery, a failed send still invalidates the earlier challenge | `src/app-api/otp.ts` | fixed (306d3d1) |
| S3 | Refresh grace lets a copied predecessor token replace a session already in use | `src/app-api/sessions.ts` | fixed (5a73870) |
| S4 | Handle approval applies to whatever is pending, not the reviewed revision | `src/social/operator.ts` | fixed (7103bd9), approval carries a revision |
| S5 | One unreviewed report suspends the subject everywhere and withdraws unrelated plans | `src/social/reports.ts` | fixed: owner chose on 2026-12-10. One report ends the person's plan in the reporter's group and keeps the pair apart; open reports from two members suspend (`report.suspendAfterReporters`). Dismissal still restores plans (cac3d6b). Checked on the phone 2026-12-10: after Lata's report Manu stayed active, signed in, and only his plan for that show ended; the others saw "Your group is smaller than usual" with no name. The group read now sends `leftMembers` (ref and first name of people who left after the reveal) and the report form lists them, so Nisha could report Manu after he left; her report suspended him (checked on the phone the same day) |
| S6 | Offline sign-out leaves the refresh session alive; push goes to expired sessions | `apps/mobile/src/api/auth.ts`, `src/social/pushes.ts` | fixed: server (906298f), app retries the revoke from its own keychain slot (411cfef) |
| S7 | Reels contact Instagram before the member plays anything; the notice omits it | `InstagramEmbed.tsx`, `packages/contract/app/notice.ts` | fixed: the notice names Instagram embeds (version 2026-12-09) |
| S8 | Production, staging and admin share one OS user and `/data` | `deploy/*.service`, `deploy/setup.sh` | fixed (1551169), one user and data dir per environment |
| S9 | Restoring an older replica brings back erased members, lifted bans, revoked sessions | `deploy/prestart.sh` | deferred (owner, 2026-12-10): sessions are revoked after a restore (1551169); erasures and bans after the restore point are redone by hand (`docs/technical/deploy.md`, restore step 5) |
| S10 | Reels WebView navigation authority (see R1) | `InstagramEmbed.tsx` | fixed with R1 |
| S11 | WhatsApp button events have no replay or message binding | `src/app-api/routes/whatsappWebhook.ts` | fixed (a3104ae) |
| S12 | OTP issuance and status expose number and delivery signals | `src/app-api/otp.ts`, `routes/auth.ts` | fixed (306d3d1); the app no longer shows "not on WhatsApp" |
| S13 | Raw PDFs reach operators; duplicate check is exact bytes only | `src/app-api/ticketFile.ts`, `src/admin/server.ts` | deferred (owner, 2026-12-10): admin serves tickets as sandboxed downloads (a2de3d1); PDF rasterizing and perceptual duplicates wait for an object store |
| S14 | Meet card is not screenshot-protected | `apps/mobile/src/app/(app)/groups/[groupId]/meet.tsx` | fixed (9118cb9) |
| S15 | Consent rows outlive the stated one-year retention | `src/app-api/housekeeping.ts` | fixed (38017a8, wired into housekeeping) |
| S16 | Store-review login gets an ordinary member with a reusable code | `src/app-api/otp.ts` | fixed (306d3d1); `REVIEWER_UNTIL` required with a reviewer phone, a session opened before it still lasts 30 days |
| S17 | iOS has no Universal Links | `apps/mobile/app.config.ts` | fixed (a2df047), production only, needs the Apple capability |
| S18 | Forwarded-for header trusted without checking the peer | `src/app-api/http.ts` | fixed (5c34d8d), `TRUSTED_PROXIES` |

## Backend (B)

| ID | Issue | Where | Status |
|---|---|---|---|
| B1 | A catalog sync can split one show into two matching pools | `src/ingestion/sync.ts`, `src/social/groups.ts` | fixed (9e8d949), a show is the event plus its dedupe group; `lookingCount` and admin upcoming shows still count by row |
| B2 | A large matching pool holds the write lock and can still place nobody | `src/social/groups.ts`, `model/grouping.ts` | fixed (59e4bac), greedy fallback, compute outside the write lock |
| B3 | Photo upload races grouping: a new face lands in a confirmed group | `src/app-api/routes/me.ts` | fixed (7103bd9) |
| B4 | OTP IP limits block shared venue Wi-Fi; failed sends spend the cap | `src/social/model/tunables.ts`, `otp.ts` | fixed (306d3d1) |
| B5 | WhatsApp webhook answers 200 when persisting failed; early statuses dropped | `routes/whatsappWebhook.ts` | fixed (a3104ae) |
| B6 | Operator alerts recorded as sent before the webhook answers | `src/app-api/alerts.ts`, `ticker.ts` | fixed (b392f35) |
| B7 | Ticker lease can expire mid-pass; push results carry no claim token | `ticker.ts`, `src/social/pushes.ts` | fixed (214263e) |
| B8 | One failed push chunk replays the earlier chunks; a deleted device stops the loop | `vendors/expoPush.ts`, `ticker.ts` | fixed (214263e) |
| B9 | Catalog sync holds one long write; thread polls write presence every 5 s | `src/ingestion/sync.ts`, `src/social/thread.ts` | fixed (dce0426, b8658c4) |
| B10 | Health stays green while ticker steps fail | `routes/health.ts`, `ticker.ts` | fixed (214263e) |
| B11 | Ticket retries and cutoff use stale state | `routes/plans.ts`, `src/social/tickets.ts` | fixed (fbbec4e) |
| B12 | Migrations rebuild live views outside a transaction | `src/migrate.ts`, `src/web/schema.ts` | fixed (41abe9b) |
| B13 | Backups cover SQLite only; restored rows point at missing files | `docs/technical/deploy.md`, `src/social/matching.ts` | deferred (owner, 2026-12-10): the restore marker revokes sessions and flags missing files (1551169); file backup waits for an object store |
| B14 | Notice cursor can skip a late insert; plan history unpaged with N+1 reads | `src/social/notices.ts`, `presenters.ts` | fixed (18a3a1d), `GET /plans` pages of 50 with `next` |
| B15 | No request id, SQLite error codes or saturation metrics | `src/app-api/http.ts` | fixed (b8658c4, 214263e, fc30cd1, grouping cap logged) |
| B16 | OTP verify spends the code before the session exists | `src/app-api/otp.ts` | fixed (306d3d1) |

## Mobile (M)

| ID | Issue | Where | Status |
|---|---|---|---|
| M1 | Online state follows API replies only; recovery stalls until another request | `api/queryClient.ts`, `api/connectivity.ts` | fixed (c53e022), expo-network feeds onlineManager; needs a native build |
| M2 | Paused mutations not resumed after restore when already online | `providers/AppProviders.tsx` | fixed (11ab2a1) |
| M3 | A failed refresh drops the last good meet card and chat from the disk cache | `api/persister.ts` | fixed (7d259cb) |
| M4 | Cold start without cached `/me` can hold the splash through long refresh retries | `api/client.ts` | fixed (c53e022), first /me gives up after 8 s and the retry screen says offline |
| M5 | Foreground push display and tap routing wait on paged notice lookups | `api/notifications.ts`, `providers/useNotificationRouting.ts` | fixed (3f30bc4) |
| M6 | Cold chat replays the whole history before showing new messages | `api/thread.ts`, `model/thread.ts` | fixed (62f3be2) |
| M7 | Meet and thread cache private photos on disk under rotating URLs | `ui/PersonAvatar.tsx` | fixed (a602aec) |
| M8 | A show link opened before onboarding lands on Home after it | `api/nativeIntent.ts`, `app/_layout.tsx` | fixed (8e51149) |
| M9 | Infinite queries keep and refetch every page | `api/shows.ts`, `api/reels.ts` | fixed: Home refresh keeps one page (d00a640), reels keep 3 pages (1d9981f) |
| M10 | Covered plan screens keep polling | `screens/plan/PlanScreen.tsx` | fixed (77e7c2f) |
| M11 | No route error boundary | `app/_layout.tsx` | fixed (e165b38) |
| M12 | Server `minAppVersion` is never enforced | `app/_layout.tsx` | fixed (e165b38), server default lowered to 0.0.0 |
| M13 | Found on the phone: an API outage while the device keeps signal pauses every read and write, so nothing asks again and the app stays offline until the network itself changes | `api/queryClient.ts` | fixed: `followConnectivity` probes `GET /config` on a 5, 15, 30, 60 s backoff while the device has signal and the API is silent |

## Device reach and accessibility (D)

| ID | Issue | Where | Status |
|---|---|---|---|
| D1 | Process death during WhatsApp OTP loses the challenge | `screens/signin/SignInFlow.tsx` | fixed (c41c4e3), needs a native build |
| D2 | Push shows enabled when registration failed; Settings grant not reconciled | `screens/settings/NotificationsScreen.tsx` | fixed (52f1f0f) |
| D3 | Ticket picker waits on a network query before opening | `screens/ticket/TicketScreen.tsx` | fixed (875b2c9) |
| D4 | Android activity recreation drops a picked photo or ticket | `screens/profile/photoFile.ts`, `ticket/ticketPicker.ts` | deferred (owner, 2026-12-10): photos and screenshots come back after activity recreation, not after a process kill. A native module (startActivityForResult plus OnActivityResult) was tried on 2026-12-10 and the result still never reached it after `am kill` in a release build. Expo's registry also drops it (request codes are saved only in onHostDestroy). Reverted. After a process kill the member picks the PDF again; revisit with device time |
| D5 | Android Back skips delete-account steps | `screens/settings/DeleteAccountScreen.tsx` | fixed (1833128) |
| D6 | Predictive back disabled | `app.config.ts` | wontfix for now: react-native-screens 4 exits the app on the back gesture (expo/expo#39092), revisit on screens 5 |
| D7 | OTP resend, countdown and Paste share one row at large text | `screens/signin/CodeView.tsx` | fixed (17199a5) |
| D8 | Chat composer can take most of a small keyboard-open screen | `screens/thread/ThreadView.tsx` | fixed (17199a5) |
| D9 | Localized digits dropped in phone and OTP entry | `model/phone.ts`, `ui/CodeEntry.tsx` | fixed (dc157de) |
| D10 | `READ_MEDIA_IMAGES` declared by a plugin and unused | `app.config.ts` | fixed (a2df047), needs a native build |

## Reels (R)

| ID | Issue | Where | Status |
|---|---|---|---|
| R1 | Embed can open the browser without a tap; Android redirect guard can pass | `InstagramEmbed.tsx` | fixed (143488c, 1d9981f) |
| R2 | A broken embed (login wall, 429, removed post) has no retry or fallback | `InstagramEmbed.tsx` | fixed (1d9981f), fallback with Try again and View on Instagram |
| R3 | Renderer termination leaves a dead player | `InstagramEmbed.tsx` | fixed (1d9981f) |
| R4 | Three WebViews stay mounted off the tab and in the background; neighbours buffer on mobile data | `ReelsView.tsx` | fixed (1d9981f): no WebView off the tab, active plus next only, next buffers after 3 s |
| R5 | Save then unsave can settle in the wrong order | `ReelsScreen.tsx` | fixed (1d9981f) |
| R6 | Playback intent drifts from the real video state | `InstagramEmbed.tsx` | fixed (1d9981f) |
| R7 | One failed next page ends the feed with no retry | `ReelsScreen.tsx` | fixed (1d9981f) |
| R8 | The hidden show page fetches and logs a view for every reel | `ReelPage.tsx` | fixed (1d9981f) |
| R9 | Date-only shows get a fake midnight time and vanish on the day | `src/social/reels.ts` | fixed (fc4ba58), `isAllDay` on the reel |
| R10 | Screen readers reach the WebView and the hidden show page | `ReelPage.tsx` | fixed (1d9981f) |
| R11 | Bridge open to every origin, third-party cookies on | `InstagramEmbed.tsx` | deferred (owner, 2026-12-10): third-party and shared cookies off, messages checked by host (1d9981f, 0d6075a); incognito stays off because it disables the cache |
| R12 | Covering Instagram's attribution is a Meta terms risk | `InstagramEmbed.tsx` | deferred (owner, 2026-12-10): View on Instagram on every reel (1d9981f); the creator name and the crop wait on a Meta terms review |
| R13 | Save accepts withdrawn reels; route inputs not strict | `src/social/reels.ts`, `routes/reels.ts` | fixed (fc4ba58) |
| R14 | Feed keeps every page and tracks position by index | `ReelsView.tsx` | fixed (1d9981f) |
| R15 | Android Back leaves the reel's show page | `ReelPage.tsx` | fixed (1d9981f) |
| R16 | Light status icons over the light loading and error states | `app/(app)/(tabs)/reels.tsx` | fixed (1d9981f) |
| R17 | No way to add or remove reels outside the staging seed | `scripts/seed-staging.ts` | fixed (7a8da85), admin Reels page with publish and unpublish |
| R18 | Found on the phone: Android labels a WebView message with the origin only, so the R11 message check dropped every `ready` and every reel fell to the fallback after 8 s | `model/reelEmbed.ts` | fixed: the Instagram origin counts as the embed, since the top frame never leaves the reel's page |
| R19 | Found on the phone: Android tab icons do not load (`AssetRegistry` is undefined in expo-asset). Cause: Uniwind 1.12.2 resolves `react-native` through its own re-export list, which lacks `AssetRegistry` ([uniwind#737](https://github.com/uni-stack/uniwind/issues/737)); predates this review | `apps/mobile/package.json` | fixed in #91 (Uniwind 1.14.0), waiting on merge |

## Not code (decisions and later work)

| ID | Item | Status |
|---|---|---|
| X1 | Rights-cleared video: organiser clips on our CDN for full-screen autoplay, Instagram as link-outs | deferred past launch (owner, 2026-12-10) |
| X2 | Multi-host design: one writer or a network database before a second server | deferred past launch (owner, 2026-12-10) |
| X3 | Load test of a hot show (grouping, uploads, chat polling, a stalled provider) | fixed (be7527f): `bench/hot-show.ts`, 1,000 members, 0 errors; found and fixed busy writes (4f1f3e4, reviewTicket) and moved to `synchronous = NORMAL` |
| X4 | Release-build performance baseline on a 3-4 GB Android and a recent iPhone | deferred (owner, 2026-12-10): e2e release build on an 8 GB Nothing A142 (2026-12-10). Cold start TotalTime 575-847 ms (median 665 of 5). Launch to Welcome about 3 s by uiautomator polling. Reels, 5448 frames over four swipes: 0.07% janky, p50 22 ms, p90 28 ms, p99 36 ms. PSS 409 MB, RSS 564 MB on the Reels tab. A 3-4 GB Android and an iPhone wait until those devices are available |
| X5 | Certificate pinning and device integrity: documented omissions in `docs/technical/security/masvs-app.md` | deferred past launch (owner, 2026-12-10) |
| X6 | Locale layer for Hindi and Telugu | deferred past launch (owner, 2026-12-10) |
