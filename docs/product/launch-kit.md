# Launch kit

Status: drafts for the public launch in Hyderabad, written 2026-12-13. The copy follows the messaging rules in [`go-to-market.md`](go-to-market.md) section 7: sell the plan, never the ache (7.1); never fake a photo (7.2); curate, do not review (7.3); label paid placement (7.5). Every claim here is something the app does today, or does once the going-alone branch merges. No "verified", no "safe", no promise about who will be at an event.

Placeholders in angle brackets: `<link>` is the store or site link with a ref code (`/go` counts it), `<handle>` the Instagram handle, `<name>` the operator who signs posts (7.7).

## The promise, in one line

"Find something in Hyderabad this weekend you can show up to alone, and know you'll be welcomed."

Short form for tight spaces: "Events you can go to alone."

## Three 15-second reels

Each reel is filmed at a real event with the host's permission, or built from the host's own clips with credit. No AI image of a venue or a crowd (7.2). No face of a member without their written yes. On-screen text is large, two lines at most, and the caption carries the full list (Instagram search reads captions, not pixels).

### Reel 1: "They knew my name"

| Time | Picture | On-screen text | Voice or sound |
| --- | --- | --- | --- |
| 0 to 3 s | A door opening onto a board game cafe, from the walker's point of view | Saturday, 4 pm. Board games in Kondapur | Cafe noise |
| 3 to 7 s | Phone in hand: the event page, the "going alone" choice tapped, then the count "6 going alone through Turnout" | Say you're going alone | Tap sound |
| 7 to 11 s | A host at a table waves the walker over (the host, filmed with consent) | The host knows to look out for you | |
| 11 to 15 s | End card: the app icon and the line | Turnout. Events you can go to alone. Free on Android and iPhone | |

Caption: "Board games every Saturday at <venue>, Kondapur, 4 pm, free entry. Say you're going alone on Turnout and the host's team gets your first name the day before. More in Madhapur, Gachibowli and Jubilee Hills this weekend: <link>"

Check before posting: the host has agreed to be on camera and to look out for Turnout names.

### Reel 2: "What happens when you walk in"

| Time | Picture | On-screen text |
| --- | --- | --- |
| 0 to 4 s | Screen recording of an event page scrolling to the newcomer details | Before you go, read this |
| 4 to 9 s | Close on three lines: "Someone at the door greets you", "You're paired up for the first round", "Beginners welcome, bring water" | What happens when you arrive alone, from the host |
| 9 to 13 s | A review card: "4.6 from 38 people who went" and one member line in quotes | And what people who went say |
| 13 to 15 s | End card | Turnout. Free. <link> |

Caption: "Every listing on Turnout says what happens when you arrive alone: who greets you, whether you're paired up, what to bring. This week: run club at KBR Park, pottery in Banjara Hills, quiz night in Gachibowli. <link>"

Use a real event and a real review, shown with the member's first name only and with the member's yes to feature it. If there are not yet 38 reviews, show the real number.

### Reel 3: "Six things you can go to alone this Saturday"

| Time | Picture | On-screen text |
| --- | --- | --- |
| 0 to 2 s | Bold type on the brand colour | 6 things in Hyderabad you can go to alone this Saturday |
| 2 to 13 s | Six host clips or posters at thumbnail size with credit, 2 seconds each, each with its time, area and price | 7 am run club, KBR Park, free / 11 am pottery, Banjara Hills, 1,200 / ... |
| 13 to 15 s | End card | All six on Turnout. <link> |

Caption: the six events in full (name, time, area, price), then "Each one tells you what happens when you arrive alone. Save one and we'll remind you on Friday."

Posters are used unaltered, at thumbnail size, with the host credited (7.2 corollary). At least two of the six are free when the week allows (7.6).

## Store graphics brief

One look across both stores: the brand colours and type from `DESIGN.md`, no photos of crowds or venues, no device frame needed. Text overlays use Inter, sentence case, no em dashes.

| Asset | Size | Content | Text overlay |
| --- | --- | --- | --- |
| Play feature graphic | 1024 by 500 PNG or JPEG, no transparency | Left: the wordmark. Right: a stylised event card (illustrated, not a photo) with a small "going alone" count chip. Keep the middle 924 by 400 free of anything critical, as Play may crop | "Events in Hyderabad you can go to alone" |
| Play icon | 512 by 512 PNG, 32-bit, up to 1024 KB | The app icon from `app.config.ts` (the brand mark from `src/utils/brandMark.ts`) on the brand background. Play applies its own rounded mask | None |
| App Store icon | 1024 by 1024 PNG, no transparency, no rounded corners (Apple masks it) | Same mark and background as the Play icon | None |
| Screenshot caption bands (optional) | Matching each screenshot | Plain band above the screen | The captions in `apps/mobile/store/screenshots.md`, as written |

Alternative overlay lines for the feature graphic, all true today: "Know what happens when you arrive alone", "Board games, run clubs, workshops. Go alone.", "Free. Hyderabad's community events in one place."

Do not put on any graphic: "verified", "safe", "trusted", a star rating we have not earned, a number of users we do not have, or a host's logo without their permission.

## Press blurb

Use as is, or cut from the end.

> Turnout is a free app for finding community events in Hyderabad that you can go to on your own: board game nights, run clubs, pottery and art workshops, quiz nights and meetups around Madhapur, Kondapur and Gachibowli. Each listing says what happens when you arrive alone, as the host describes it: who greets you, whether you are paired up, what to bring. Members can say they are going alone, and the event shows how many others are, as a count. If they choose, Turnout passes their first name to the host's team the day before so someone can greet them. After the event, members leave a short review for the next person going alone. Turnout links to each host's own booking page, or their WhatsApp or Instagram, and takes no payment and no commission. It launches on Android and iPhone in December 2026. Contact: <email>.

One-line version: "Turnout is a free Hyderabad app that lists community events you can go to alone, and tells you what happens when you walk in."

## Instagram

### Bio (150 characters at most)

```text
Hyderabad events you can go to alone.
Board games, runs, workshops, quizzes.
New picks every Thursday.
Free app below
```

That is 117 characters with the line breaks. The link in bio is `<link>` with ref `ig-bio`.

### Launch post (carousel, 5 slides)

| Slide | Picture | Text on the slide |
| --- | --- | --- |
| 1 | Brand colour, large type | Turnout is live in Hyderabad |
| 2 | Screenshot 2 (event with newcomer details) | Every event says what happens when you arrive alone |
| 3 | Screenshot 3 (going-alone count) | Say you're going alone. See how many others are |
| 4 | Screenshot 4 (reviews) | Read what people who went say |
| 5 | Brand colour, store badges | Free on Android and iPhone. Link in bio |

Caption:

```text
Turnout is live. It's a free app for community events in Hyderabad that you can go to on your own: board games in Kondapur, run clubs at KBR Park, pottery in Banjara Hills, quiz nights in Gachibowli.

Every listing tells you what happens when you walk in: who greets you, whether you're paired up, what to bring.

Say you're going alone and the event shows how many others are. If you like, we pass your first name to the host the day before, so someone looks out for you.

Booking is on the host's own page, or over their WhatsApp or Instagram. We take no payment.

Picks for this weekend every Thursday, here and in the app. Link in bio.

- <name>
```

## First-week host outreach

Send to each host whose events are listed, by Instagram DM or WhatsApp, from the operator's own account. One message, no follow-up spam: one reminder after 5 days if there is no answer, then stop. Record replies in the admin's organiser contact, never in a spreadsheet with members' data.

```text
Hi <host name>, I'm <name> from Turnout, a free app that lists community events in Hyderabad that people can go to on their own.

Your <event or series> is listed here: <host page link>. It's free, and every listing links to your own booking page, or to your WhatsApp or Instagram if you don't have one. We take no commission.

A couple of things I'd love your help with:

1. Your newcomer details. A few lines on what happens when someone arrives alone: who greets them, whether they're paired up, the skill level, what to bring. And four small things: is the food vegetarian, is alcohol served, can someone just watch, and how do people find you at the door? People decide to come based on this. Reply here and I'll add them.

2. Names before the event. Members can tell us they're coming alone and choose to share their first name with you. From 24 hours before your event, I can send you those first names (no phone numbers, nothing else) so someone can say hello at the door. Would you like that? Who on your team should get them?

<Only for a host with no booking page:>
3. People who say they're coming. People can tell us in the app that they're coming to your event. I can tell you how many, and send you the name and number of those who agreed to share them. Would you like that?

For your next date, paste your post at <site link>/list-your-event and we'll read the details. It's free, and you need no account.

If anything on your page is wrong, or you'd rather not be listed, tell me and I'll fix it or take it down the same day.

Thanks, <name>
```

If a host answers only some of it, send the short list of questions later: Hosts in the admin, Edit, "Copy questions for the host". Leave a question they skipped as "Not asked yet", and never fill one in from the event's title or photos. The line on how to find them needs the place it is about; if they also meet somewhere else, give that date a line of its own. When "Ask again" shows beside a host, ask if their line on how to find them is still right, then press "Still right" or write the new one.

What not to say to hosts: that members are checked or vetted, a number of members we do not have, or that Turnout will bring a certain number of people.
