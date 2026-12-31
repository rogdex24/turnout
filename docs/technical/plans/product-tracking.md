# Product tracking, search, location and host numbers

Status: built on 2026-12-23 on `feat/product-tracking`, with unit tests. Not deployed, and not yet run on a phone. This was the proposal; it is now the record of what exists, what is left and what to set at deploy. What each table holds and for how long is in [`../data-map.md`](../data-map.md).

It answers three questions. What do people do in the app? What do they search for and not find? What can we show a host to prove Turnout sends them people?

## Decisions

The owner decided these on 2026-12-23 ([P5](../../product/decisions.md)):

- We ask for GPS while the app is open, not for the area someone lives in. The proposal had an area question instead.
- PostHog gets the member id, after a yes.
- No automatic deletion at PostHog when an account is deleted. Google Play and Apple both ask for it, so this has to be settled before the store forms go in ([`../release-gate.md`](../release-gate.md), item 40).
- PostHog's US region.

## Who counts what

| Where | Who it covers | What it is for |
| --- | --- | --- |
| Play Console, App Store Connect | Everyone on Android, people who share on iPhone | Installs, uninstalls, install source |
| PostHog | In the app, people who said yes. On the website, everyone, with no person | How the app is used: screens, time, taps, paths, return visits, phone model |
| Our database | Everyone, in the app and on the website | Host numbers and search words |

Host numbers cannot come from PostHog, because it sees only people who agree. If one in three says yes, a host with 100 viewers would be shown about 33. PostHog's own guide says to use your own database where the number must be accurate ([best practices](https://posthog.com/docs/product-analytics/best-practices)).

## What is built

### Hosts on events

AllEvents, District and Luma now give the host's name, and `sync` turns it into an `organiser` row. An event takes the name from its primary listing, else from another live listing of the same event. The operator's own choice is never overwritten.

Measured on 2026-12-23 by running these three sources into a new file: 282 of 488 listed events (58%) have a host, 188 hosts in all. In the development database of 8 December, with every source, it was 1 of 477.

| Source | Events with a host |
| --- | --- |
| AllEvents | 168 of 374 |
| District | 105 of 105 |
| Luma | 9 of 9 |

AllEvents is low because 226 of its 389 events that day came from "Event Navigator", an account that copies other people's events. That account and three more like it are left out by account number (`LISTING_ACCOUNTS` in `allEvents.ts`), so those events have no host until the operator sets one. District now makes about 17 more requests a run, one per event page. Its host is the name District shows on the page, never the legal name of the account: a page with no shown name gives no host. A District run fails when more than 5 event pages, and more than one in ten, have no date we can read, so a change to their pages delists nothing.

### Counting (`src/social/stats.ts`)

One row in `view_log` per day in India, thing, viewer and where they came from. People are distinct viewers in a day, opens are the sum of `n`. Someone who comes back the next day counts again, as Google does for a business page.

- **What is counted.** Event pages and host pages opened, reels that settled on screen, reels played for 3 seconds, and taps on a host's website or Instagram. A view beside a reel counts only once the swipe has settled, so a half-swipe adds nothing.
- **Who a viewer is.** A hash of the day's random value and the member id, or on the website the IP address and browser name. The random value is deleted when the day is over. After that nobody can tell who it was, except from a backup, which holds it 7 more days.
- **Where the app sends from.** `src/api/stats.ts` holds rows in memory and sends a batch every 5 seconds, at 50 rows, or when the app goes to the background. Rows not sent are lost if the app is killed. A batch that got no answer goes again under its own id, and the server counts it once. Every push to an event or a host passes `from`; a missing one counts as `link`.
- **The website.** The server counts the page when it serves it. Bots (`isbot`), prefetches and HEAD requests are not counted, and neither is a page that another site loads as an image, with fetch or in a frame (`Sec-Fetch-Mode`, `Sec-Fetch-Dest`). A count that fails never fails the page; it is logged and alerts the operator at most once an hour. A page or a booking link waits about 0.2 s for a lock and then goes out uncounted.
- **Booking links.** `/go/` skips the same requests, and a click once the event is over, because clicks are what a host pays for. Booking links and a host's website link carry `utm_source=turnout&utm_medium=referral`, so a host sees us in their own tools. Instagram links do not.
- **Limits.** One address counts at most 100 times a day for one page, and the same for one booking link. A member's booking taps count up to 60 an hour, and their opens of one event, host, link or reel up to 20 a day. Past a limit the person still gets the page or the link.
- **What the app may count.** Only what we show: a listed event, a website or Instagram link the host has, a reel that is not taken down. Anything else in a batch is dropped without an error.
- **Our own phones.** Members in `STATS_EXCLUDED_MEMBERS` are not counted, and their saves, follows and "I went" are left out of the admin's numbers. Their reviews stay in, as on the host's public page.

### Search

- **Engine.** `GET /api/events?q=` in `src/web/search.ts`, on SQLite's FTS5. It reads title, host, venue, area, kind and description of every event in the next 400 days, best match first. A half-typed "trekki" finds what "trekking" finds, when an event has that word. The answer has the 50 best and `total`, how many matched. When nothing matches it answers the closest events, marked `closest`. The index is in memory and is rebuilt when an event's text changes. Store it at about 2,000 events.
- **Where.** A search screen in the app, opened from Home. The website's map keeps its own search box, which filters in the browser.
- **What is kept.** One `search_log` row per search: the last words typed, how many events matched, where it was typed, the area, the hour, and the event opened. A list of closest matches is kept as 0, so gaps show. No member is on the row, and the exact time is not either, so the request log cannot tell who searched. Phone numbers in any script and emails are removed first. Kept a year.

### Location

- **The question** comes once, after the first name: "See what's near you". A no is remembered. Near me on Home and Location on the You tab can ask again.
- **What is sent.** The place rounded to three decimals, about 110 m, at most once an hour while the app is open. The server keeps the last one only and works out the area.
- **What it does.** Near me shows events within 5 km in time order, measured on the phone, and finds the person again when they come back to the app or pull to refresh. The area goes on the member's views and searches, without the member.
- **Turning it off** in the phone's settings makes the app ask the server to forget the place, the next time it is opened.

GPS says where someone is, not where they live. Read the areas as "where people use Turnout".

### PostHog and Sentry in the app

Off until a yes, on the screen after the notice or on the You tab. Then:

| What | How |
| --- | --- |
| Installs, opens, updates, return visits | The SDK's lifecycle events. `app_opened` is gone |
| Screens and paths | `$screen` with the route pattern, never a real id |
| Taps | The button's test id, never its text |
| The person | `identify` with the member id, and the area. Nothing else about them |
| Phone | Model, system, app version, language, time zone |
| Recordings | On, with text, pictures and web views hidden on the phone. How many is a setting in the project |
| Surveys | The pop-ups are in the app. A survey is written in PostHog and needs no release |
| Our own events | 17, listed with their properties in `apps/mobile/src/analytics/events.ts` |

PostHog does not get the place, the push token, console lines or request addresses. Turning it off stops new events and recordings at once and drops the events that were waiting. The last part of a recording already made may still be sent: PostHog's native part has no way to empty its queue. Sentry also times one screen load in ten.

Not used: feature flags, group analytics (a paid add-on that would still miss people who said no; `host_id` is on the events instead), and location from the network address.

### PostHog on the website

The JS snippet on every page but an invite (`/i/`), those under `/table/` and those under `/list-your-event`, only when `POSTHOG_WEB_KEY` is set. Page views and clicks, no cookie, no person, no recording. What is typed in the map's search is taken out of the address before it is sent.

### What we read

- **Admin, Numbers** (`/numbers`): people and opens by day, hosts, events and areas. A host's page (`/numbers/:id`) has reels, page, sources, saves, booking taps, "I went" and reviews, for any range up to a year. "Copy for WhatsApp" makes a message with totals only. It puts booking taps first, calls the counts visits, and says that a tap is not a booking. An area with fewer than 10 visits has no number on a host's page. One person on ten days is ten visits, so the areas are for us: do not read them out to a host.
- **Admin, Searches** (`/searches`): what was not found, what is searched most, by area.
- **"Did you go?"** now also goes to a member who opened the booking link and did not save the event.

Every Monday, one page:

| If we see | We do |
| --- | --- |
| Many searches for something we don't list | Sign a host for it. The search count is the first line of the message |
| People use Turnout in an area with few listings | Sign hosts there |
| A reel most people skip | Ask the host for another clip |
| A reel people watch but don't open | Fix the event's title, date or price line |
| Many views, few booking taps | Check the price, the link and the newcomer details |
| A host with strong numbers | Send them the summary |

Small numbers jump around. Do not judge a reel under about 50 views. Under about 100 views, show a host the counts and not a percentage.

## Left out on purpose

- **A daily check for dead booking links.** Sync already reads each source again four times a day and delists what is gone.
- **A private web link for each host, and "shown in the list" counts.** Build them when a host pays. The WhatsApp summary does the job until then.

## Left to do

1. **Settle deletion at PostHog.** The notice, the delete screen and `/delete-account` say today that the data stays there. If that changes, change `packages/contract/app/deletion.ts` and the notice with it.
2. **Try it on a phone.** One reel watched, swiped to its event and booked should show as 1, 1, 1 and 1 on that host's page. Doing it again the same day adds taps, not people. Then watch a recording from an Android phone. One from an iPhone simulator, on 2026-12-24, showed all text, pictures, fields, the code boxes and the Instagram embed as black.
3. **District.** A run reads 222 pages and the limit is 250. Over the limit the whole source fails, so raise it before the city grows past it.
4. **MeraEvents and Communitie** were not changed. On 8 December Communitie named a host on 1 of 53 events, and our MeraEvents samples hold no host at all.
5. **Merging hosts.** One host can appear under two spellings, and the admin has no merge.
6. **Time on a screen** needs a saved query in PostHog. It has not been written, because there is no project yet.
7. **Where installs come from.** Links we post are not tagged per post, and the Play referrer is not read.
8. **`view_log` has no end date.** Total up old days at about 5 million rows.

## At deploy

1. **PostHog project, US region.** Put its key in `EXPO_PUBLIC_POSTHOG_KEY` (EAS, `preview` and `production`) and `POSTHOG_WEB_KEY` (the host). It is one key and it is public. Leave both host settings unset.
2. **Switches in that project.**
   - Session recording on, with sampling. Start at 10%: the free plan has 2,500 phone recordings a month. Use the project-wide sampling setting; the newer trigger groups need a later SDK than ours.
   - "Enable cookieless tracking", under Settings, Project, Web analytics. Without it PostHog drops every event from the website.
   - Surveys on, before the first one is written.
   - "Discard client IP data" in the project's IP setting. We use the address for nothing. Website events lose the address anyway.
   - Read the retention for events and for recordings and write it in `apps/mobile/store/data-safety.md`.
3. **`STATS_EXCLUDED_MEMBERS`** on the host: the team's member ids and the reviewer's. The id is on the admin's account page.
4. **New native builds.** An EAS Update cannot add the location and PostHog modules.
5. **Store forms.** Location, search history and device ids are now collected, and recordings go under app interactions. Answers: [`data-safety.md`](../../../apps/mobile/store/data-safety.md) and [`privacy-labels.md`](../../../apps/mobile/store/app-store/privacy-labels.md). Settle item 1 above first.
6. **A lawyer reads the notice.** The questions are in [`../release-gate.md`](../release-gate.md), item 18.

A new notice version makes every member agree again. There are none yet, so do this before the first store build.

## Cost

PostHog is free to 1,000,000 events a month ([pricing](https://posthog.com/pricing)). The estimate is 45 events a visit with taps on, so about 22,000 visits a month from people who share. If that gets close, turn tap capture off first. Our own tables add no service.
