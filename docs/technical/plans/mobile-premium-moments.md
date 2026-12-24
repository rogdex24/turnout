# Premium experience plan for the mobile app

Status: proposal, 2026-12-24, researched on the app as it was before the guide-first launch (decision P4). Moments 2 to 7
belong to go-together and wait for it ([go-together.md](../../product/go-together.md)). What was built for the guide is in
[mobile-interactions.md](mobile-interactions.md).
"Checked" below means read in the code or in the visual baselines.

## 1. The idea

The app already looks good. It goes quiet at the moments that matter: being accepted, getting a group, seeing who is
coming, arriving. Fix those moments and leave the rest calm.

One object carries the whole app: **your ticket stub**. You pick a night and it becomes a ticket. The ticket gets
stamped when a person accepts it. It waits sealed until three hours before the show, then tears open once to show the
cafe and the faces. The morning after, it is yours to keep.

The exclusive feeling comes from something true. A person looks at every profile and every ticket. We say that act
plainly. We do not say "exclusive", and we show no waitlist, member number or acceptance rate, because we would be making
them up.

Human connection is shown, not argued. The line is "Meet over coffee first, so you walk in knowing a few faces." No
health statistics, and never "alone" or "lonely" (`docs/product/go-to-market.md` 7.1).

## 2. What is wrong today (checked)

| Problem | Where |
|---|---|
| A person you turn down gets a message. A person you accept hears nothing. | `src/social/operator.ts:159`, `packages/contract/app/notices.ts` |
| "I'm here" turns into a grey disabled button, and the faces sit under it | `apps/mobile/src/screens/meet/MeetView.tsx:337` |
| The meet card appears in one frame, with no motion or haptic | same file |
| On Android the giant meet time is cut flat at the top | `apps/mobile/src/ui/typography.ts:48` (the fix runs on iOS only) |
| "Group confirmed" looks like "Finding your group", and all three progress bars look finished | baseline `plan-group-confirmed` |
| No search. Home filters by area only, though the server also takes dates and category | `apps/mobile/src/screens/home`, `src/web/queries.ts:49` |
| The ticket disappears once you have a plan | plan, meet and after screens |
| Every show comes back with `image_url: null`, so posters are flat colour | `src/web/api.ts:167` |
| "N people are looking" counts you too | `src/social/shows.ts:104` |
| Onboarding says "You are just not walking in alone", which our own rule bans | `apps/mobile/src/copy/welcome.ts:19` |
| Reanimated is installed and no file in `src` uses it. `@gorhom/bottom-sheet` is installed and unused | `apps/mobile/package.json` |

## 3. The seven moments

Two playable prototypes exist: the seven moments, and the everyday interactions with a Today and New switch.

| Moment | What the person gets | Motion | Haptic | Needs |
|---|---|---|---|---|
| 1. First screen | Real shows. Tap one and it becomes your ticket, with the evening laid out under it | The tapped ticket stays, the rest leaves, 0.5 s | None | App only |
| 2. Welcome in | "Welcome in, Asha.", their name on a card, a short note from the person who looked | Card rises, name prints, under 0.8 s, once ever | Success | New notice kind, one migration, contract |
| 3. Find, go, send | Search that answers on every key. The ticket stays on screen until the job is done | Upload fills the stub at its real speed. Accepted stamp, 0.28 s, once | Light tap for the stamp | Server `q` parameter for text search |
| 4. Group set | A large number and "Opens at 5:00 PM". Third step stays hollow | Bar fills, number fades in, 0.7 s, once per show | Success | App, plus category on plans |
| 5. The reveal, T-3h | Time and cafe first, then faces above the button | The one tear. Readable by 0.9 s, settled by 1.2 s, any tap skips | One firm tap | App only |
| 6. "I'm here" | Your face lights up, the count moves, the button says "You're here" | Ring, count, check, 0.4 s | Success. Light tap when someone else arrives | App only |
| 7. Morning after | The kept stub first. "I didn't feel comfortable" and Report stay visible under it | None | None | App only |

Details that are easy to get wrong:

- "I'm here" answers on tap and rolls back if the server refuses. Others arrive by the 30 s poll, so it can lag.
- The upload bar shows real bytes, never a timer. We put no "working on it" show on checks that can end in no: in the
  [labour illusion study](https://www.hbs.edu/ris/Publication%20Files/Norton_Michael_The%20labor%20illusion%20How%20operational_f4269b70-3732-4fc4-8113-72d0c47533e0.pdf)
  showing effort made bad outcomes feel worse.
- "Your group of 5" is the group's size. We do not say 5 people met.
- The approval also starts a grouping pass, so "Welcome in" and "You have a group" can land together. Show Welcome first.
- Six faces at today's 62 dp do not fit in one row on a 360 dp phone. Use 48 dp or wrap to two rows.

## 4. Onboarding, screen by screen

One thought per screen, one button per screen.

| Screen | Words |
|---|---|
| Cover | "Good shows start an hour early." "Meet a small group at a cafe. Then go in together." "Which night looks good?" |
| Your evening | "Here's how that night goes." 5:00 PM see who's in your group. 7:00 PM meet at a cafe nearby. 8:00 PM the show. "If enough people join, your group is set the day before. You bring your own ticket." Button: "Keep this night" |
| Notice | "What we keep, and why." |
| Phone, code | "Where should we send your code?" "Enter your code." |
| You | "What should your group call you?" |
| Group | "Who would you like to go with?" |
| Handle | "One link, looked at by a person." |
| Done | "That's you, Asha." "A person will look at your profile." |
| Accepted, later | "Welcome in, Asha." |

"Keep this night" saves the show on the phone only. After sign-in the app opens that show.

## 5. Interactions

This is the most important part of the plan, so it has its own build spec: [mobile-interactions.md](mobile-interactions.md).
It covers every touch in the app, the exact springs and haptics, the unhappy moments and the bugs found on the way.

The short version:

- It answers your finger within 80 ms, never jumps, and anything you drag can be caught.
- Good news moves, bad news only fades. What happens once is rich, what you do all day is quick.
- Every moment plays once, can be skipped with a tap, and becomes a fade under Reduce Motion.
- Haptics are for outcomes, never for plain taps. Reduce Motion no longer silences them.
- No sound and no confetti.

This changes a rule. The spec, the brief and `apps/mobile/src/ui/moments.ts` allow motion and haptics on three moments only.
`DESIGN.md` changes first.

## 6. Components

Keep the registry in `apps/mobile/src/ui` (Button, Chip, Field, Row, Sheet, Note, Poster, PersonAvatar, StatusStep,
SkeletonRow and the rest) with its stories and tests. Add no UI kit and no new dependency.

**Merge what is copied.** The bottom dock is written again on about ten screens. `TicketStub` lives inside `ShowView.tsx:119`. Progress
bar, big numeral, live chip and skeletons also have more than one copy. Move each into `src/ui` once.

**Borrow the maths, not the package** (all MIT):

| Need | Source |
|---|---|
| Press spring | [SwipeUI](https://swipeui.app/components) |
| Check that draws itself, staggered faces | [Kinetik UI](https://github.com/NURULLAHTURGUT/kinetikui) |
| Ticket outline with notches | [AniUI](https://github.com/anishlp7/aniui) `buildSilhouettePath` |

**From libraries.dev.** Good reference for effects. Its React Native ports need Skia, and two of them
(`border-beam-native`, `thinking-orbs-native`) are not on npm. Use it to look, not to install.

**Not now.** Lottie and Rive. Skia was on this list and came in on 2026-12-24 (`docs/technical/decisions.md`).
[Pulsar](https://github.com/software-mansion/pulsar) haptics (its iOS fixes are merged but not released).
Poster-to-page zoom (Expo's version [adds about a second](https://github.com/expo/expo/issues/42797); wait for Reanimated
4.8 with SDK 59).

## 7. Order of work

"Interaction n" means step n in section 4 of [mobile-interactions.md](mobile-interactions.md).

**0. Fixes, no design approval needed**
- The bugs in section 7 of the interactions spec. The quick message one waits for the owner's yes, because it changes what a
  tap does.
- Cut-off meet time on Android.
- "Alone" and "on your own" out of the copy, and both words added to `copy.test.ts`.
- `lookingCount` leaves out the viewer.
- Remove `@gorhom/bottom-sheet`.

**1. Foundation**
- Reanimated 4.7.2 and Worklets 0.13.3, in one new native build. The first fixes views that can stay invisible on Android. The
  second fixes an [iOS crash on reload](https://github.com/software-mansion/react-native-reanimated/issues/11018) that an EAS
  Update can trigger, and passes the 14-day rule on 2026-12-29.
- Jest set up for Reanimated, Gesture Handler and Worklets.
- `DESIGN.md` motion section and the ticket object, light and dark.
- Interactions 1 and 2: the switch and the press. Merge the copies from section 6.

**2. First booking feels right**: interactions 3 to 7. The show page, the sheet, the keyboard, the code page and the upload.

**3. The night itself**: "I'm here", the reveal and group set, with interactions 8, 9, 12 and 13, and the unhappy moments.

**4. Welcome in**: notice kind, a numbered step in `src/migrate.ts` that rebuilds `notice` for its CHECK
(`src/social/schema.ts:240`), contract, push text. Sent once per member, not again after a new photo.

*Stop here, ship, measure.*

**5. Onboarding**: cover, evening, one thought per screen. Name, gender and group choice must be saved together
(`PATCH /me/profile`), so keep a draft on the phone.

**6. Find and book**: interactions 10, 11 and 14. Tonight, This weekend and category chips, then search (saved shows first,
server `q` second), the stamp, the kept stub.

**7. Later**: Live Activity (needs an Apple account and push key), shared poster transition with SDK 59.

Batch each step into one visual change. A restyle can touch up to 800 baseline images.

## 8. Decisions for the owner

1. **Motion and haptics beyond three moments.** Two more big moments (Welcome in, ticket accepted) and the everyday
   interactions. Recommend yes. Four smaller decisions are in section 8 of the interactions spec.
2. **Your name on "Welcome in"**, with a one-line note. Recommend yes. It is what makes the check feel human.
3. **Posters.** The spec wants a one-colour duotone. `go-to-market.md` 7.2 says organiser images stay unaltered and small.
   Recommend unaltered. The ticket design works with no image, so this blocks nothing.
4. **Private Instagram accounts.** The check needs to see a face. Recommend offering LinkedIn or a short-lived public
   switch, so women who keep accounts private are not pushed out.
5. **"Usually within an hour" and "within a day"** are in the app now. Nobody has measured them. Measure or remove.
6. **A shorter privacy notice** with the full text behind it. Needs a legal check, and it should mention analytics.

## 9. How we know it worked

One number: of the people whose group is confirmed, how many tap "I'm here", and how many go again within 60 days.
Then two early signals: share who add a ticket after "Welcome in", and share who open the meet card within an hour of T-3h.

Count onboarding steps on the server. The app sends no analytics until someone turns it on in settings, so onboarding
would record nothing.

## 10. Not solved here

- The unhappy moments (no group, ticket turned down, late, first at the cafe) have a written design in the interactions spec.
  Only "no group" has been drawn.
- iPhone push does not work yet, so moments 2, 5 and 6 are weaker there until it does.
- Everything needs a check on a mid-range Android phone before baselines are updated.

## 11. Research sources

Reference tools added to T3 Code, free tiers: Screenrove, Inspo, One Page Love, Pablooo, beUI (no key), Refcat, Lazyweb,
Flownato (sign-in), Inspicado (was returning 503). Mobbin and Appllama need a paid plan.

Patterns that shaped this plan:

- [Timeleft](https://timeleft.com/changelog/) moved its reveal closer to the event and goes straight to your event after booking.
- [DICE](https://builtformars.com/company/dice) asks for notifications in the context of one event.
- [Flighty](https://developer.apple.com/news/?id=970ncww4) aims for "almost boringly obvious" information while you travel.
- [Partiful](https://brands.nickharty.com/designs/partiful/DESIGN.md) keeps its frame neutral so the event brings the colour (unofficial teardown).
- [Peak-end rule](https://www.nngroup.com/articles/peak-end-rule/): people remember the peak and the end, which is why moments 5 to 7 matter most.
- [Apple on motion](https://developer.apple.com/design/human-interface-guidelines/motion) and [Material 3 motion](https://m3.material.io/styles/motion/overview/how-it-works).
