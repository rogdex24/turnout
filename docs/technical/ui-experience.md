# UI experience: motion, feel and personal prompts

Status: plan, 2026-12-10. The product wants the app to feel crafted and personal, in the way CRED feels: physical motion, considered haptics, and copy that knows who you are. This file says how to build that so it stays consistent and cheap to maintain. The rules themselves go in `DESIGN.md` first, as every UI rule does.

## What exists to build on

- **Libraries:** `react-native-reanimated` 4 with `react-native-worklets`, `react-native-gesture-handler` 3, and `expo-haptics`. That covers springs, gesture-driven motion and layout transitions without a new dependency.
- **Springs and press feedback:** named in `apps/mobile/src/ui/native.ts`, and DESIGN.md already names the `snappy` spring.
- **Haptics:** one file, `src/ui/moments.ts`, enforced by the `haptics-only-in-moments` dependency rule.
- **Reduce Motion:** `src/ui/reduceMotion.ts`, tested. Reduce Transparency is handled by `src/ui/glass.ts`.
- **Copy:** every string in `src/copy`, with a test that bans guilt copy and identity-check wording.

## The system

### 1. Motion is a vocabulary, not a per-screen choice

Define a small set of named motions in DESIGN.md and one module (`src/ui/motion.ts`), and use only those:

| Name | Use | Shape |
|---|---|---|
| `enter` | A screen or sheet arriving | A spring from slightly below and transparent |
| `press` | Any tappable surface | Scale to about 0.97 on press-in, the `snappy` spring back |
| `reveal` | Content appearing in a list | A staggered fade and rise, capped at the first 6 items |
| `celebrate` | A milestone (first save, passport stamp, review posted) | Scale overshoot plus a `moments` haptic |
| `morph` | One element becoming another (a poster opening into the event page) | A shared transition, or a matched scale and position if that is not supported |

Rules:

- Springs, not durations, for anything a finger starts. Durations only for fades.
- Every motion has a Reduce Motion form, usually an instant change or a plain fade. A test renders each named motion with Reduce Motion on.
- Motion never blocks input. A tap during an animation goes through.
- Check Reanimated 4's current support for shared-element transitions (with `ctx7`) before `morph` depends on it.

### 2. Haptics follow moments, not taps

`moments.ts` maps product moments to haptics:

| Moment | Haptic |
|---|---|
| Saved | Light |
| Booked (tapped through to the organiser) | Medium |
| Stamp earned | Success |
| Error | Warning |

Most taps get none: haptics on everything numb the user. Add a moment to the map; never call `expo-haptics` from a screen.

### 3. Depth and material

Glass and elevation tokens already exist. The CRED look leans on soft light, deep dark surfaces and tactile cards. Extend the tokens in DESIGN.md: one card material and one raised-press state. Don't add a texture or gradient per screen.

A richer effect layer (shaders, particles for `celebrate`) would need `@shopify/react-native-skia`. It is a large native dependency, so measure the bundle and frame cost on a mid-range Android phone before adopting it. Start without it.

### 4. Personal prompts

Personal copy comes from pure functions in `src/model` (no React Native imports, tested), fed by what we know and render through `src/copy`:

| Signal | Example prompt |
|---|---|
| Time of day and weekday | "Free this Saturday morning? Two beginner runs near Kondapur." |
| Area (from the device, never stored on the server) | "3 things within 2 km tonight." |
| Follows and saves | "Boardrama posted Sunday's date." |
| First week in the app | "New here? Start with these five, all beginner-friendly." |
| After an event | "How was the quiz night? Your review helps the next person going alone." |

Rules:

- A prompt is built from a member's own data. It never says anything about another person.
- No guilt or streak pressure ("You haven't been out in 2 weeks" is banned). The copy test enforces the word list.
- A prompt has one action. If it has none, it is decoration; cut it.
- Personal prompts are a home-screen slot with a fallback. With no signal, the slot shows the weekly picks.

### 5. Performance budget

- Animate only transform and opacity on the UI thread. Never animate layout properties in a list.
- With the React Compiler on, do not add `useMemo` or `useCallback` for animation speed. Profile with the Argent React profiler first.
- Each new motion gets a Storybook story, so the visual-diff job captures it.
- Check on a mid-range Android phone (the Nothing Phone on adb), not only the iOS simulator.

## Order of work

1. Write the motion vocabulary and the material tokens into DESIGN.md.
2. Build `src/ui/motion.ts` and use it in `press` and `enter` across existing screens. This is the biggest felt change for the least code.
3. Add `reveal` and `celebrate` with the guide's new screens (saves, follows, reviews).
4. Add personal prompts with the home slot and its fallback.
5. Do `morph` last, once the guide's poster and event screens are final.
