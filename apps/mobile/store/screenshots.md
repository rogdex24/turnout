# Screenshots

Both stores take the same shots. Play needs 2 to 8 phone screenshots; the App Store needs at least one 6.9 inch (1320 by 2868) or 6.5 inch iPhone set, up to 10 (https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications). They come from the pinned device runs that make the visual baselines, so they show the real screens drawn from Storybook fixtures (made-up events, hosts and first names), never a real person, a real review or a real phone number.

## Where the pictures come from

`apps/mobile/.maestro/visual/baselines/<target>/<story>/<theme>-<text>.png`, in Git LFS. A CI device run makes them and `bun scripts/visual-accept.ts <run-id>` commits them (`docs/technical/plans/mobile-visual-testing.md`). Use `android-large` for Play and `ios-large` for the App Store, `light-default.png` (light theme, default text).

## The list, in store order

| # | What it shows | Story id | In `stories.json` today | Caption |
| --- | --- | --- | --- | --- |
| 1 | This week's events | `screens-home--loaded` | Yes | Find something on in Hyderabad this weekend |
| 2 | One event, with the newcomer details | `screens-event--ready` | Yes | Know what happens when you arrive alone |
| 3 | The going-alone count on an event | The going-alone story added by the going-alone branch on `Screens/Event` | No | See how many are going alone through Turnout |
| 4 | Reviews on an event | `screens-eventreviews--three` | No | Reviews from people who went |
| 5 | A host's page | `screens-host--loaded` | No | Follow a host and hear about new dates |
| 6 | Saved events | `screens-saved--loaded` | No | Save an event and get a reminder |
| 7 | Writing a review | `screens-reviewform--empty` | No | Leave one line for the next person |
| 8 | Sign in | `screens-signinphone--empty` | Yes | A code on WhatsApp, no password |

The first two are enough to submit if the others are not ready. Reels have no Storybook screen (the feed is an Instagram embed), so no reel shot goes in; a reel frame would also show someone else's video.

Owner step before the shots exist: add the five "No" stories to `apps/mobile/.maestro/visual/stories.json`, run `mobile-device.yml` by hand on the release commit, and accept the run with `scripts/visual-accept.ts`. Adding them without accepting a run makes `visual-compare.sh` fail the target, so do both in one change.

## Rules for the images

- Light theme, default text. The dark and largest-text shots stay baselines only.
- Play: each side between 320 and 3840 pixels, and the long side no more than twice the short side. The `android-large` shot is 1440 by 3120, a little taller than 2 to 1, so crop the status bar and the gesture bar to 1440 by 2880. The App Store takes the `ios-large` shot as it is if it matches an accepted size; otherwise scale it to 1320 by 2868. The cropped or scaled file is a derived copy; do not commit it over a baseline.
- The clock in every shot reads 9:41 (`device-run.sh` pins it).
- Captions are plain, say what the screen does, and never say "verified" or "safe". If the owner adds a caption band on the image, use the captions above as written.
- Also needed: the Play 512 by 512 icon and 1024 by 500 feature graphic, and the App Store 1024 by 1024 icon. The brief is in `docs/product/launch-kit.md`.
