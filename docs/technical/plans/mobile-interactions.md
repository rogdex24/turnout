# Interactions

Status: approved by the owner on 2026-12-24. The build spec for everything a finger touches. The seven big moments are in
[mobile-premium-moments.md](mobile-premium-moments.md).

This was researched on the app as it was before the guide-first launch (decision P4), so it covers go-together pages the guide
does not have. The guide's part is built, and the rules that hold today are in `DESIGN.md` under "Mobile app", Motion. Where
the two differ, `DESIGN.md` wins. The built version uses React Native's own `Animated`, not Reanimated.

| Steps | State |
|---|---|
| 2 press, 3 instant event page, 6 code page, 8 opening from a notification, 10 retry and offline, 11 changing area, the save icon in 14 | Built for the guide. Seen on an iPhone 17 simulator, not yet on a phone |
| 5 the button rides the keyboard | The keyboard stays up from page to page. Moving the button with it on Android waits for a check on a phone |
| 1 test build with motion off, haptics under Reduce Motion | Not built. Haptics stay silent under Reduce Motion, as before |
| 4 sheet, 7 ticket upload, 9 chat, 12 plan changes, 13 one ticket, section 5, section 8 | Wait for go-together ([go-together.md](../../product/go-together.md)) |

How it was made: 219 interactions were listed from the code. Each spec was written, then attacked by a product review and a
technical review against the installed packages. What is below is what survived, with their corrections.

## 1. How it should feel

1. **It answers your finger first.** Every touch shows something within 80 ms.
2. **It never jumps.** Nothing on the page moves because something else appeared.
3. **You can grab it.** What you drag follows 1:1, can be caught mid-way, and keeps your speed.
4. **Good news moves, bad news only fades.** Nobody gets a bounce with a rejection.
5. **What you do often is quick, what happens once is rich.** Opening a show is instant. The reveal is not.

## 2. The numbers

Springs, computed with the installed Reanimated spring code:

| Name | Damping / stiffness / mass | 90% there | Looks still | Overshoot | Used for |
|---|---|---|---|---|---|
| snappy | 30 / 320 / 1 | 176 ms | 241 ms | 0.8% | Release of a press, sheet closing, chat bubble |
| gentle | 22 / 140 / 1 | 300 ms | 470 ms | 0% | Sheet opening, plan bar arriving |
| reveal | 18 / 120 / 1 | 280 ms | 542 ms | 1.1% | Big moments only |

`snappy` is 20 / 320 today and overshoots by 12%. The finished callback of an unclamped spring fires 0.6 to 1.1 s after the
start, long after it looks still, so never chain the next step onto it.

Fades: 150 ms in, 100 ms out, `cubic-bezier(0.2, 0.8, 0.2, 1)`.

Haptics, all in `src/ui/moments.ts`:

| When | iPhone | Android |
|---|---|---|
| A big moment succeeds | Success | Confirm on Android 11 and later, today's Success below |
| The reveal | Medium, as today | Medium, as today |
| Ticket stamp, someone arrives, message held | Light | Context_Click, Long_Press for the hold |
| A code, field or file is refused | Error | Reject on Android 11 and later, silent below |

Never on: a plain tap, tab, chip, scroll, sheet, chat message, save, or any bad news.

## 3. Five helpers, used everywhere

| Helper | Job |
|---|---|
| `src/ui/motion.ts` | The springs, the fades, and one switch for Reduce Motion and the test build |
| `src/ui/primitives/Press.tsx` | Replaces `press.ts`. One press for every control |
| `src/ui/Fade.tsx` | Swaps one state for another in place |
| `src/ui/primitives/Sheet.tsx` | Rewritten so it can be dragged |
| `src/ui/ProgressLine.tsx` | Upload line, driven by real bytes |

No new package. `react-native-keyboard-controller` is already installed and unused.

## 4. The specs, in build order

### 1. One switch
Reduce Motion keeps fades and drops travel. Haptics still play. The test build turns all motion off, so baselines show end
states.
- Start from Reanimated's `useReducedMotion()`, then follow the live system setting.
- Give every animation `ReduceMotion.Never` and choose move or fade ourselves. In Reanimated 4.7.1 a fade that is reduced by
  the system can leave a view invisible on Android.
- In the test build, leave `entering` and `exiting` out. Key it on `EXPO_PUBLIC_ALLOW_CAPTURE`.

### 2. Press
**Today** one hard step to 97% and back. **New** down in 80 ms, up on `snappy`.
- 0.97 for buttons. 0.94 for chips, icon buttons and the photo tile, where 3% cannot be seen. Rows, cards and links dim to
  0.85 instead, 80 ms in, 160 ms out.
- Rows in a list wait 60 ms, so a scroll that starts on a card does not make it blink.
- Watch out: use `.get()` and `.set()`, because `.value =` makes the React Compiler skip the component. Style functions are
  dropped silently, so narrow the prop type. The dim must multiply a disabled button's opacity, not replace it.

### 3. A tapped show is already there
**Today** grey blocks, then the page snaps in. **New** the page is complete in its first frame, from the list the phone already
has. Late lines fade into space that was kept for them.
- Grey blocks appear only after 150 ms with nothing to show, and have the shape of the real page.
- If the full read fails, keep the page and retry quietly. Only "not found" takes it away.
- Use `router.navigate`, not `push`, so a double tap opens one page.
- Pictures fade in over 150 ms, but not when they come from the cache. On the meet card fade each face once only, or they fade
  again on every 30 s refresh.

### 4. A sheet you can hold
**Today** the scrim slides up with the panel, and the handle does nothing. **New** the scrim's strength follows the panel, and
the handle works.
- Opens on `gentle`, closes on `snappy` with the overshoot clamped (264 ms).
- Drag from the handle and header. Pulling up resists. On release, position plus speed times 0.12 s decides: past half the
  height it closes.
- The Go sheet can always be closed. The Leave sheet waits for its answer, 20 s at most.
- **Call 112 runs on the tap and waits for no animation.**
- Watch out: on iPhone a second sheet opened before the first has gone never appears, and the app thinks it is open. Report
  and Leave open from the first sheet's `onDismiss`.

### 5. The button rides the keyboard
**Today** on Android the keyboard covers the button, then the button jumps on top of it. **New** they move together.
- Phone and code pages first, then the other forms. Leave the chat on its current method until the list below is done, or
  the newest messages end up behind the keyboard.
- The keyboard stays up from the phone page to the code page. A drag puts it away.

### 6. The code page
**Today** the keyboard drops during the check. A wrong code wipes the boxes and leaves the keyboard closed. **New** the keyboard
stays, wrong digits go grey so they can be compared, a warning line appears in space already kept, and the next key starts a
new code. One error buzz.
- **Watch out, this one can lock people out.** The field cuts input to six digits and sends any six. If the wrong digits
  stay, a seventh key sends the same wrong code again and uses up a try. Write that failing test first. Keep the refused code
  and never send it twice.
- No signal is not a wrong code. Keep those digits at full strength and offer to check again.

### 7. Buttons that work, and the ticket upload
**Today** the label moves sideways for the spinner, the ticket box changes size, and a bar pushes the page down. **New** nothing
moves.
- The spinner sits outside the label and starts after 150 ms, so a fast answer shows none. When a button's job changes, it
  ignores taps for 300 ms.
- The empty and filled ticket boxes have one height. The picture settles from 0.96. A 4 dp line inside the box's edge follows
  the bytes. At 100% the words say we are waiting for the answer.
- A failure is explained right above the button, with an error buzz.
- "I'll do it later" works during an upload, and coming back shows it still running.

### 8. Landing in the right place
Most people arrive from a push on the day of the show.
- **Closed app:** the splash stays until the right page is ready, 1 s at most, with Home beneath it so back works.
- **Open app:** a push refreshes the plan, the list and the group on screen. Today it refreshes nothing.
- Going home always goes back, never forward (`router.dismissTo`). Ship the `(tabs)` anchor and the Go sheet's close in one
  change, or a shared link closes to Home instead of the show.

### 9. Chat
**Today** a quick message goes to the whole group in one tap. The list shifts when "Sending" goes away. **New**:
- A quick message fills the box, and a second tap sends it. It never overwrites a draft.
- Your bubble springs from its corner at 70% strength and turns solid when stored. "Sending" shows only after 3 s.
- A message that failed stays last, above the box, with a warning icon and "Didn't send. Tap to try again."
- Other people's messages fade in. If you have scrolled up nothing moves, and a pill says "2 new".
- Watch out: a stored message gets a new key, so it blinks. Keep one key for its life. Two messages with the same words must not
  match the same stored one.
- If the chat's time runs out while you type, keep your words on screen so you can copy them, and say they were not sent.

### 10. Notices, retry and offline
- Try again keeps the page and the button turns busy. If it fails again the sentence changes, so people know it tried.
- The offline bar waits 1.5 s, stays at least 3 s and fades. Today one failed request pushes the page down.
- Save with something missing scrolls to the first missing thing and focuses it.
- No toasts. A message stays where the problem is.

### 11. Changing area
The chip changes colour in 120 ms. Old rows dim if the new ones take more than 100 ms, then the new rows fade in from the top.
Offline, show that area's own offline state, never another area's shows.
Pull to refresh spins only when someone pulled.

### 12. The plan changes while you watch
**Today** everything swaps in one frame. **New** the finished step fills from the left in 250 ms, the words fade, then the
button rises.
- A change that arrives while the page is opening waits until it has landed. Times, places, a smaller group and a closed plan
  never wait.
- Read the group at the exact reveal time and again 5 s later. Today the plan can sit on "any moment now" for up to a minute
  after T-3h, because the plan's state moves on a 30 s server tick and the page polls every 60 s. The group read opens on the
  server's clock, so let that decide.

### 13. One ticket from page to page
The ticket sits in the same place, 96 dp high at most, on the ticket, plan, meet and after pages, and those pages dissolve into
each other. Everywhere else keeps the phone's own slide. Build it with the reveal.
- Watch out: set expo-router's `ThemeProvider` background first. Without it, fades flash light grey in dark mode on Android.
- True shared elements wait for Reanimated 4.8 with SDK 59.

### 14. Smaller things
A saved heart fills and scales from 0.7. "Save" becomes "Saved" in the button. Your own photo settles in as the face does.
Tapping a face on the meet card opens it large, if the owner agrees (section 8).

## 5. The unhappy moments

These matter more than anything after step 10. All work with data the app already has.

| Moment | Today | New |
|---|---|---|
| **No group formed** | The plan vanishes from Home. The page shows three grey bars | The bar stays, in quiet words, until the page has been opened. One fade, no bars. What happened, "Your ticket is still yours", then real shows whose groups are still open |
| **Ticket turned down** | "We couldn't use your ticket", with no deadline | The reason, what a good screenshot shows, "Send it by Thu 8:00 PM", and the button. No promise of a group |
| **Running late** | The countdown disappears at the meet time | "Meeting now", then the walk to the venue. "Tell them you're late" opens the chat with the message ready to send |
| **First to arrive** | "1 of 5 here", then nothing | "You're the first one here." When the next person checks in, their ring fades in with one light tap |
| **First message** | "Say hello to your group" and chips for people already walking | The group's faces above the words, and a first chip that is true at that hour, such as "Hi, see you at 7" |
| **Group called off on the way** | The card changes at the next poll | It changes at once, keeps the cafe address, and leads with the next step |

## 6. What stays still

The phone's own page slides and back swipe. Tabs. Rows and faces arriving in a list. The countdown, times and prices. Digits as
you type. Grey blocks, with no shimmer. The system switch. The map. Glass on iOS 26. Settings, report and the notice.
No shake for errors, no typing dots, no rolling numbers, no confetti, no sound.

Rejected in review: numbers that roll or rise, a held highlight on a card you came back to, moving the offline bar next to
"I'm here", a "Code accepted" line, a haptic on the reel heart.

## 7. Bugs found on the way (checked in the code)

| Bug | Where |
|---|---|
| Offline, a newly picked area shows the last area's shows | `HomeScreen.tsx:37`, `keepPreviousData` |
| Leaving from the meet card returns you to that group's live card until the next poll. The group is never marked old | `CancelScreen.tsx:37` |
| The Group chat and Ticket rows on the plan look like rows and do nothing | `PlanView.tsx:195` |
| One tap on a quick message sends it to the group, with no undo | `ThreadView.tsx:329` |
| Background refreshes show the pull to refresh spinner by themselves | `HomeScreen.tsx:59`, `PlansScreen.tsx:27` |
| Done on the ticket page leaves two copies of the plan in the back stack | `app/(app)/plans/[planId]/ticket.tsx:14` |
| When the chat's time runs out while you type, your draft and unsent messages vanish | `ThreadScreen.tsx:111`, `ThreadView.tsx:324` |

Likely, from the list library's source, not seen on a phone: your own new chat message can land below the bottom edge of the
list.

## 8. Decisions for the owner

The owner said yes to all four on 2026-12-24. They wait for go-together.

1. **Quick messages take two taps.** Recommend yes. It stops accidental messages to the group.
2. **Tap a face to see it large**, after T-3h, first name only. It helps people find each other. It also makes a stranger's photo
   bigger. Recommend yes, with screenshots blocked as they are now.
3. **A push when someone reaches the cafe.** Today nothing tells a person whose phone is in their pocket. Recommend yes, to people
   who are already there, one per arrival.
4. **Undo for "I'm here".** A mistaken tap tells everyone something false, and the server has no undo. Recommend two minutes.

## 9. Rules to change first

`DESIGN.md`, `docs/product/design/mobile-final/spec.md:54-55`, `docs/technical/plans/mobile-app-brief.md:130-134` and the comment in `moments.ts`
allow motion and haptics on three moments only. They need one edit before any of this is built: a motion section with the
tables above, the new press depths, and "we never fade glass ourselves, a page change by the system may".

## 10. How to check it

- **First step of all:** set up Jest for Reanimated, Gesture Handler and Worklets. The first import breaks the suite without it.
- **In tests:** each change plays once and not on a second visit, Reduce Motion takes the fade, a refused code is never sent
  twice, closing works with motion off, and Call 112 is immediate.
- **By hand, both phones,** because the test build has motion off: drag and flick the sheet, open two sheets in a row, sign in
  end to end with the keyboard, open a push with the app closed, and send in the chat with the signal off.
- **On a mid-range Android phone, release build:** 95% of frames on time for the sheet, the area change and the reveal.
- The thread Maestro flow changes, because a quick message now needs a second tap. Those flows are started by hand, so CI
  will not catch it.

## Sources

Values and patterns came from [beUI Native](https://github.com/starc007/beui-native) (MIT) for sheets, code entry and chat,
[Screenrove's motion library](https://screenrove.com/motion) for durations, [NN/g](https://www.nngroup.com/articles/animation-duration/)
on timing, Apple on [motion](https://developer.apple.com/design/human-interface-guidelines/motion) and
[haptics](https://developer.apple.com/design/human-interface-guidelines/playing-haptics), and
[Android's haptics guidance](https://developer.android.com/develop/ui/views/haptics/haptics-principles).
