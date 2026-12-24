# Finding an event in the app

Status: built 2026-12-24. It replaced the three rows of controls on Home (`WindowToggle`, `AreaPills`, `TagChips`). The rules for the screen are in `DESIGN.md`, Finding an event.

## Why the chips go

We measured the sync of 8 December 2026: 470 upcoming events, classified with today's rules.

| Field | Events that have it |
|---|---|
| Start date and time | 470 |
| Map point | 463 |
| Area other than "other" | 419 |
| Category other than "other" | 264 |
| Price | 211, of which 55 are free |
| Photo at the source | 161 |
| Any tag | 109 |
| Solo-friendly tag | 2 |
| Host name | 1 |

Nineteen of the 22 chips filter on activity tags. Six of those return nothing: cycling, yoga, book club, photography, walks and
volunteering. A new layout for the same chips would keep the dead ends.

## The standard

1. Answer first. A screen opens on results under a sensible default, never on a question.
2. One control says the current choice in words, with its count and the word Filters. A new filter goes inside the sheet, never in a
   second row.
3. A filter earns its place when people ask for it, most items have the value, and choosing it changes the list. The order that gives
   us is When, Where, Kind, Price.
4. Every choice shows how many results it leaves with the other choices kept. Zero cannot be picked. If a list still ends up empty,
   name the one choice to drop and what that gives.
5. Say what is missing. When a filter leaves out events because a fact is unknown, print how many. Never show "other" as a label.
6. A prompt is a person's own words over a literal filter and a live count. It needs a real quote behind it and 3 or more results. It
   sets only filters the sheet has, and is the same for everyone. It never promises a welcome, safety or company we cannot show.
7. Short fixed sets are a grid. Long sets are a vertical list with ticks. No filter scrolls sideways. Targets are 44 dp or more. A
   chosen option is ivory with a tick.
8. Photos belong to answers, not to questions. Show the whole picture with nothing printed on it and the facts as text beside it. An
   event without one gets the drawn poster. A photo never changes the order.

## Prompts

The first three that have 3 or more events and are not the current choice.

| Words | Filter | Where the words come from |
|---|---|---|
| I'm free tonight | Today, after 5 pm | Posts asking about free evenings |
| After work tomorrow | Tomorrow, after 5 pm, Monday to Friday only | "Feeling pretty lonely on weekends and after work too" |
| Around Kondapur and Gachibowli | This weekend, those two with Madhapur, Hitec City and Financial District | "meet new people around Kondapur/Gachibowli" |
| Without spending much | This weekend, free or up to ₹500 | "without spending too much money" |
| A night out | This weekend after 5 pm: music, comedy, plays, clubs | Our reading of the posts |
| Make something | Workshops this weekend | Our wording, no quote yet. Test before use (rule 6) |

"I'm going on my own" is held back until at least 3 events have a host note, a passing review score or a going-alone count. Two of the
470 events are tagged solo-friendly today.

## Evidence and its limits

The words come from 14 posts by people in Indian cities, 8 of them about Hyderabad, and 15 reviews of event apps, nearly all from outside
India. Every quote was found again at its source. It is a small sample picked by searching, not a survey, and nobody in it uses our app.

- Time and being alone came up most (14 of 29 each), then place, activity, and having few filters that are remembered (8 each).
- People narrow events by [time, place and type](https://ir.cwi.nl/pub/19272).
- Long sideways rows hide their later items. NN/g asks for the last one to be [3 to 4 swipes away](https://www.nngroup.com/articles/mobile-carousels/).
- Filters named after an occasion were [heavily used](https://www.smashingmagazine.com/2015/04/the-current-state-of-e-commerce-filtering/) in shop tests.
- A quiet Filters button [gets missed on phones](https://design.education.gov.uk/design-system/components/filter), so ours has a border, a word and the count.
- Against prompts alone: a chat box did [worse than visible filters](https://arxiv.org/abs/2610.28639) for browsing live events. The
  prompts sit beside the filters and never replace them.

No study we found compares tappable prompts with chips on a phone. Test with 5 to 8 newcomers.

## Faults found on the way, both fixed

- With no dates sent, `/api/events` stops at 7 days, so "Upcoming" on Home hid everything later. Home now sends its dates.
- `image_url` was always null in `src/web/api.ts`, so no photo could reach the app.

## What is not done

- Search is the existing search screen, opened from the button at the top. It does not take the filters along.
- Pictures are the source's own files. Of 144 events with one, the median was 65 to 267 KB by source, 8 were over 1 MB and the largest 5 MB.
  Make our own copies of at most 800 px if Home feels slow on mobile data. The sources' terms for using their images were not read.
- "Make something" has no quote behind it yet (rule 6).
- Trade fairs are found by words in the title and labels (`audience:trade` in `packages/contract/tags.ts`), so a new kind of fair needs a new word.
  An event gets the tag at its next sync.
