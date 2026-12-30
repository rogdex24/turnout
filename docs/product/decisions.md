# Product decisions

The decisions that set what Turnout is, newest first. Each says what we chose, what we rejected, and why. When a later decision overrides an earlier one, the earlier entry stays and says so.

Technical decisions live in [`../technical/decisions.md`](../technical/decisions.md).

## P6. 2026-12-28: places to go on your own, beside the events

**Decision.** The guide also has places: a walk, a lake, a museum, a market. The launch list is 24 to 32 of them, each somewhere one person can go on any day, with one true line, one line on what to do there alone, and one credited photo. They have a screen of their own in the app behind one row on Home, and `/places` on the site. The operator checks and publishes every one.

**Why.** The owner asked for city exploring and a city guide: things to do, with more kinds of venue that could pay later. Events are thin on a weekday, and someone who opens the app on a Tuesday should still find somewhere to go. A lake is there every day and needs no host.

It widens P4 and does not replace it. The promise is still an event you can show up to alone and be welcomed at. Nobody welcomes you at a lake, so a place says "on your own" and never "you'll be welcomed".

**Rejected.**

- Reviews, ratings or tips in our own voice. Nobody on the team has been to these places, so each line says only what a source we can name says.
- Hours, fees and "open now". They change without telling us, and a wrong one sends someone to a closed gate. The page links to the place's own site and says to check.
- "No booking" on the row. Some museums sell tickets. The row says "No event needed", which is true of all of them.
- A list bought or copied from a maps service: their terms forbid keeping it, and it would be every cafe in town.
- A tab or a filter for places. The app is about events, and the row stands where someone has run out of them.
- Places on the event map. They would hide the events among them.

**What it means.** The rules for the words, the operator's steps and what comes later are in [`guide.md`](guide.md), Places. How it is built: [`../technical/decisions.md`](../technical/decisions.md), 2026-12-28. Nothing about a member is stored.

## P5. 2026-12-23: count for hosts, ask for location, use PostHog in full

**Decision.** The owner chose four things.

- Location by GPS, after a yes. The app does not ask which area someone lives in.
- PostHog knows a person by their member id, after a yes.
- Deleting an account does not delete that person's data at PostHog. Someone who wants it gone writes to us.
- PostHog's US region.

Separately from PostHog, our own database counts everyone who opens an event, a host or a reel, and keeps what people search for, with no name on any row.

**Why.** Hosts are who will pay, and they need numbers for everyone, not for the people who agreed to share. PostHog cannot give those. Searches with no result say which host to call next.

**Rejected.**

- An area question after sign-up, the first proposal. It says where people live, which GPS does not. The owner chose GPS.
- A random PostHog id that is never tied to the account. It is more private and needs no deletion, but it cannot follow one person across phones and reinstalls.
- Deleting the PostHog person together with the account. Google Play and Apple both ask for this. The point stays open as item 40 of [`release-gate.md`](../technical/release-gate.md) and has to be settled before the store forms go in.
- Host numbers from PostHog. It sees only the people who said yes, so a host would be shown a fraction.

**What it means.** The privacy notice, both store forms and the data map changed. What was built and what is left: [`../technical/plans/product-tracking.md`](../technical/plans/product-tracking.md).

## P4. 2026-12-10: launch the community event guide; pause go-together

**Decision.** Turnout launches as a guide to community events in Hyderabad: things you can show up to alone and be welcomed at (board games, run clubs, casual sport, workshops, meetups). The go-together vertical (ticket upload, group matching, group chat, meet card) comes out of the app and the server in the guide-first rewrite. Its pure rules and prop-driven app pieces stay in the tree, parked and tested; its database, route and screen code is deleted and kept on the git tag `archive/go-together`. When go-together returns its wiring is rebuilt on the new schema around the parked rules, not switched back on. See [`go-together.md`](go-together.md).

**Why.**

- Cold start. The guide is useful to the first person who opens it. Go-together needs four or more people with tickets to the same performance, who all want company, before anyone gets a group. Ads would pay to reach that tiny slice.
- Operations. The guide needs no ticket review, cafe picking, chat moderation or incident response.
- Sources. Community events mostly come from open sources (Luma, MeraEvents, AllEvents, organiser pages) or can be had by asking the host. Go-together's events come from BookMyShow and District, which have no public API, and BookMyShow's terms forbid commercial reuse.
- The promise is the answer to loneliness on its own. At a board game night the host seats you with strangers, so there is nothing to match.

**Rejected.**

- Launching both at once: the app loses its meaning and the ad message splits in two.
- Hiding go-together behind a flag: every shared screen, route and ticker pass would need a branch, for a feature that will be redesigned anyway.
- Leaving all of it in the tree unused or commented out: the database code would have to be updated at every schema step or would stop compiling. Only the parts that do not touch the database stay.
- Go-together first: a sharper ad, but it fails on liquidity in month one. This reverses P3.

**What it means.**

- The one-line promise: "Find something in Hyderabad this weekend you can show up to alone, and know you'll be welcomed."
- The asset is a list of recurring hosts with their newcomer details, not the number of scraped listings. See [`guide.md`](guide.md).
- The BookMyShow feed is switched off before launch. District public pages may stay as linked-out listings. Communitie needs a partnership (its terms forbid scraping at scale).
- Go-together comes back later as a feature on selected partner events, piloted with one organiser who puts the invite in their booking confirmation. It does not come back as a second tab.
- Pass bar at day 90 (a judgement to tune to the ad budget, not a benchmark): 25 attributable arrivals a week for four weeks, 20% of first-time attendees going again within 30 days, five hosts sending their next date unprompted.

**Inputs.** An independent product review by Codex (gpt-6.2-astra) and Claude reached the same answer. Sources: [Timeleft](https://timeleft.com/how-it-works/), [Luma discovery](https://help.luma.com/p/searching-for-events), [BookMyShow terms](https://in.bookmyshow.com/static/terms-and-conditions/), [District llms.txt](https://www.district.in/llms.txt), [Communitie terms](https://communitie.in/terms-and-conditions), [AllEvents city API](https://developer.allevents.in/docs/guides/city-events-page), [AllEvents promotion](https://support.allevents.in/article/99-how-does-allevents-promote-my-event).

**Open.**

- Settled 2026-12-10: there will be a person on the ground in each city, attending sessions and collecting newcomer details. This overrides [`SPEC.md`](SPEC.md) section 4's remote-operator assumption, and it means the schema carries a `city` from the baseline (see [`../technical/schema-target.md`](../technical/schema-target.md)).
- [`go-to-market.md`](go-to-market.md) 7.3 says "curate, do not review". Member reviews (see [`guide.md`](guide.md)) are consistent with it, since the operator still writes no first-hand claims. The rule needs one line saying member reviews are allowed and labelled as such.

## P3. 2026-10-26: tag-along first (reversed by P4)

**Decision.** Build go-together ("tag-along") as v1: upload a ticket, get grouped with four to six strangers going to the same show, meet at a cafe first. Record: [`v1-tagalong.md`](v1-tagalong.md).

**Why then.** A paid ticket is a trust filter. A group is a safer first meeting than a pair. The show gives everyone something to talk about.

**What happened.** The full loop was built: server, admin and mobile app. P4 pauses it for the cold-start and operations reasons above.

## P2. 2026-10-10: the name

[`open-questions.md`](open-questions.md) Q1 recorded `Hyd Tonight` on 2026-10-10. On 2026-12-10 the working name became **Turnout**, which the app, the store listing and the packages already use. It is still a working name: confirm it before the first ad. The repository keeps `hydsocial` internally, and every user-visible string goes through one constant. The site shows the name since 2026-12-30: until then it was still Hyd Tonight.

## P1. 2026-09-08: an aggregator first, complete over curated

**Decision.** Turnout starts as a complete, structured aggregator of Hyderabad events, with a hand-picked weekly digest on top. Tag-along is deferred to a later phase. Record: [`SPEC.md`](SPEC.md) section 4 and [`phases.md`](phases.md).

**Why.** Completeness is machine work that a remote operator can do. Structured data pays three times: filters for people, `schema.org/Event` for search, and feeds for AI assistants. The audience is the asset that later verticals launch to.

**Status.** P4 returns to this shape and narrows it to community events.
