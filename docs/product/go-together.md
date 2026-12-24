# Go-together (paused)

Status: built, then taken out of the app for launch (decision [P4](decisions.md)). It will be rebuilt on the new schema when it returns, not switched back on.

## What it is

You already have a ticket for a show. You don't want to go alone. Turnout puts you in a group of four to six people with tickets to the same performance (open, or women-only). You chat in a group thread, meet at a cafe before the show, and give feedback after. The full product record is [`v1-tagalong.md`](v1-tagalong.md).

## What was built

- **Server:**
  - Plans, ticket proof upload and operator review.
  - Matching with gender caps and the met graph.
  - Group lock and the reveal at T-3h.
  - Group thread and check-in.
  - Morning-after feedback, downvotes and the stop rule.
  - Reports, bans and the group notices.
- **Admin:** ticket review, handle review, cafe picking, report queue, accounts, bans.
- **App:** the go sheet, plans, ticket upload, group and meet card, thread, after-show, report.

## Where the code is

The guide-first rewrite splits go-together by whether it touches the database. The full recovery recipe, for whoever rebuilds it, is in [`AGENTS.md`](../../AGENTS.md) under "Parked: go-together".

| Part | Where it is | State |
|---|---|---|
| Pure rules: matching, eligibility, the schedule (T-24h to T-60m), tunables, group loss, plan state, thread window | `src/social/model/` | Parked in place. Not called by any route, still tested by `bun run check`. |
| Shared rules: women-only, `normalizeHandle`, ticket file checks, and the go-together API schemas (plans, groups, thread, feedback) | `packages/contract` | Parked in place, tested in `test/contract.test.ts`. |
| App pieces that render from props (meet card, thread bubble, plan steps and similar) and the pure app models | `apps/mobile/src` | Parked: Storybook stories and unit tests only, no route. |
| DB code, routes, ticker passes, admin pages, app screens, e2e and Maestro flows | Git tag `archive/go-together` | Deleted from `main`. They were tied to the old tables and are rewritten for the new ones. |

To read or reuse a deleted piece:

```sh
git show archive/go-together:src/social/groups.ts          # read one file
git checkout archive/go-together -- src/app-api/routes/groups.ts   # bring one back as a starting point
git diff archive/go-together main --stat                   # see everything the rewrite removed
```

The parts that are not go-together stay live, because the guide uses them: sign-in, sessions, devices and push, notices, consent, account deletion, bans and reports of accounts, the ticker, reels, and the admin's account pages.

The tests for the deleted DB and route layers (`appPlans`, `appGroups`, `appThread`, `appTickets`, `socialGroups`, `socialTick` and the rest) are on the tag too. They are the best record of the behaviour we worked out: when rebuilding, port each test to the new tables first, then write code until it passes.

## Why not a flag

Hiding it behind one flag, or leaving all of it in the tree unused, would mean a branch in every shared screen, route and ticker pass, plus tests in both states, for a feature whose data model changes anyway ([`../technical/schema-target.md`](../technical/schema-target.md)). Unused code that touches the database either has to be updated at every schema step, or stops compiling and decays unnoticed. So only the parts that do not touch the database stay in the tree, where their tests keep proving they work.

## How it comes back

Not as a second tab. It returns as "Go together" on selected partner events:

1. Pilot with one recurring comedy night whose organiser puts the invite in the booking confirmation. Events come from the organiser, not from a scraped feed.
2. Measure:
   - The share of eligible requests that reach a group of four by the cutoff.
   - Actual meetups.
   - Operator minutes per group.
   - Whether women-only requests get filled.
3. Charge a fee per group that actually forms before trying any subscription.

## Decided for its return

The owner agreed to these on 2026-12-24. The build notes are in [`mobile-interactions.md`](../technical/plans/mobile-interactions.md).

- A quick message fills the box, and a second tap sends it.
- After T-3h, tapping a face on the meet card shows it large, with the first name only and screenshots blocked.
- When someone reaches the cafe, the people already there get a push, one per arrival.
- "I'm here" can be undone for two minutes.

## The ticket-first idea

Ticket-first means no event list at all: an event exists only when a member uploads a ticket. It can work, with limits:

- A QR code is often an opaque admission credential, so it may not name the event.
- OCR can confuse two shows at the same venue, and a screenshot can outlive a transfer or a cancellation.
- Each performance still needs a shared record, so the first ticket holder has a link to recruit the next three.

In the target schema, this is an event with `origin = 'member'` that is never listed publicly.
