# Maestro flows

Flows run against the e2e variant (`com.turnout.app.e2e`, scheme `turnout-e2e`), which reaches the host at `10.0.2.2` on Android and
`localhost` on iOS. Maestro CLI 2.11.0 is the pinned version (https://docs.maestro.dev).

| Path | What it does |
|---|---|
| `config.yaml` | The workspace: runs `flows/*.yaml` in the order of `flowsOrder`, which lists every flow |
| `flows/launch.yaml` | A fresh install opens and shows the Welcome screen |
| `flows/smoke.yaml` | Checks the seeded server answers, then does the launch check |
| `flows/onboarding.yaml` | The Welcome cards, the notice, the usage question (Not now), sign-in with a code, the profile form (a first name) and the location screen (Continue, then no to the phone), ending on Events |
| `flows/nav-guards.yaml` | A signed-out phone stays in onboarding even when an event link opens the app, the four tabs (Events, Saved, Reels, You), Back from an event, and a cold start that skips onboarding |
| `flows/otp-errors.yaml` | The code step when it goes wrong: a wrong code, too many tries, a refusal, a number not on WhatsApp |
| `flows/browse.yaml` | Events tab: the list, the window toggle, area pills and tag chips, Clear filters, and a card opening its event with the host row and the ticket stub |
| `flows/offline-home.yaml` | Home without a connection keeps the saved events and says so, a cold start offline opens on them, and a refresh clears the notice |
| `flows/deeplink-event.yaml` | A custom-scheme link to an event opens it (`event/<id>`, the old `show/<id>` and `e/<id>`), and a link to any other screen lands on Home |
| `flows/save.yaml` | Save on an event page turns to Saved, stays after the page opens again, and a second tap takes it back |
| `flows/settings.yaml` | The You tab and its pages: notifications, the privacy notice with its WhatsApp (Meta) and banned-only phone hash lines, and the grievance page ("Details not set" on this server) |
| `flows/delete-account.yaml` | Delete account: what goes and what stays, Keep my account, a wrong code, the right code ending at Welcome, then a relaunch and the same number starting fresh at the profile form |
| `flows/review.yaml` | A member who went to a past event writes a review from the event page, then sees Edit your review |
| `flows/push-routing.yaml` | A tap on a push goes through the e2e build's `turnout-e2e://push` link: a reminder opens its event, a review request opens the review form, and a parked go-together kind, an unknown kind or a bad id goes Home |
| `subflows/` | Steps the flows share: open the phone step, send a code, enter a code, sign in as a seeded member, open a link, and go back |
| `visual/capture-story.yaml` | Opens one Storybook story and takes a screenshot (see `visual/README.md`) |
| `scripts/expect-events.js` | Fails a flow when the seeded server does not answer |
| `scripts/network.js` | Cuts and restores the seeded server's connection for `offline-home` |
| `scripts/reset-limits.js` | Empties the server's sign-in rate limits before a seeded member signs in again |
| `scripts/otp-code.js` | Reads the last sign-in code for a number from the server's test route (needs `TEST_TOKEN`) |
| `ci/device-run.sh` | What a CI device job runs: pins the clock and screen, runs the flows, then captures every story in `visual/stories.json` |
| `push/` | The iOS push check, outside the workspace because a push is sent between its two flows: `arm.yaml` signs in and sends the app to the home screen, `event-reminder.json` is the sample payload (Expo push service shape, the data under `body`), `tap.yaml` opens Notification Center, taps the push and checks that the reminder's event opens |
| `ci/ios-push-check.sh` | What the `ios-small` job runs after the capture: `arm.yaml`, `xcrun simctl push booted com.turnout.app.e2e push/event-reminder.json`, then `tap.yaml`. It proves the handler, not delivery |

Run locally, with an e2e build installed on an emulator or simulator:

```
MOBILE_SERVER_PORT=3917 bun e2e/mobile-server.ts  # the seeded server, on the port the e2e build points at
maestro test -e SERVER_URL=http://localhost:3917 -e TEST_TOKEN=<the STAGING_TEST_TOKEN the server printed> apps/mobile/.maestro
```

The flows take `SERVER_URL` and `TEST_TOKEN` only from `-e`. A flow must not give either one a default in its own `env:` block:
Maestro applies a flow's `env:` after the `-e` values, so a default of `""` hides the token and every code lookup answers 404.
`test/maestroFlows.test.ts` fails if a default comes back.

The e2e build points at `E2E_API_PORT` (3917 by default), so start the server on that port with `MOBILE_SERVER_PORT`. CI does the same.

## Go-together flows

The plan, ticket, group, meet card, thread, report, after-show and funnel flows, the `start-plan` and `operator` subflows and the
`operator.js`, `clock.js` and PostHog sink scripts were deleted when go-together was parked (`AGENTS.md`, "Parked: go-together").
They are on the git tag `archive/go-together`.
