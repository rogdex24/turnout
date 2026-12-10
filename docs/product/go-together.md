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

The guide-first rewrite removes it from `main`. Before that commit, the tree is tagged `archive/go-together`. To read or reuse a piece:

```sh
git show archive/go-together:src/social/groups.ts
git checkout archive/go-together -- src/social/model/   # bring a folder back to start a rebuild
```

The parts that are not go-together stay, because the guide uses them: sign-in, sessions, devices and push, notices, consent, account deletion, bans and reports of accounts, the ticker, and the admin's account pages.

Worth reusing as is when it returns, because they are pure and tested:

- The matcher rules (`src/social/model/matchable.ts`, `eligibility.ts`, `schedule.ts`, `tunables.ts`).
- The women-only rule and handle normalization in `packages/contract`.
- The ticket file checks.

## Why not a flag

Hiding it behind one flag would mean a branch in every shared screen, route and ticker pass, plus tests in both states, for a feature whose data model changes anyway ([`../technical/schema-target.md`](../technical/schema-target.md)). Removing it and rebuilding later is less code and less risk.

## How it comes back

Not as a second tab. It returns as "Go together" on selected partner events:

1. Pilot with one recurring comedy night whose organiser puts the invite in the booking confirmation. Events come from the organiser, not from a scraped feed.
2. Measure:
   - The share of eligible requests that reach a group of four by the cutoff.
   - Actual meetups.
   - Operator minutes per group.
   - Whether women-only requests get filled.
3. Charge a fee per group that actually forms before trying any subscription.

## The ticket-first idea

Ticket-first means no event list at all: an event exists only when a member uploads a ticket. It can work, with limits:

- A QR code is often an opaque admission credential, so it may not name the event.
- OCR can confuse two shows at the same venue, and a screenshot can outlive a transfer or a cancellation.
- Each performance still needs a shared record, so the first ticket holder has a link to recruit the next three.

In the target schema, this is an event with `origin = 'member'` that is never listed publicly.
