# The community event guide

Status: the vertical we launch with (decision [P4](decisions.md)). This is the product spec. The data model behind it is [`../technical/schema-target.md`](../technical/schema-target.md); the presentation plan is [`../technical/ui-experience.md`](../technical/ui-experience.md). Optional features to choose from later are in [`feature-options.md`](feature-options.md).

## The promise

"Find something in Hyderabad this weekend you can show up to alone, and know you'll be welcomed."

Who it is for, first: people new to Hyderabad, or new to its social life, who live or work around Madhapur, Kondapur and Gachibowli. They have evenings and weekends free and no group to go with.

What we are not: a ticketing site, a dating app, or a complete list of every concert in the city. Big ticketed shows stay out unless a host makes them a social event.

## How it works

Turnout runs in two halves.

1. **Acquire.** Pull events from every source we are allowed to use, have hosts submit their own, and add what the operator finds by hand. Decide once, at ingest, what each event is: category, activity, area, venue point, organiser, and whether it repeats. Keep what each source said apart from what we decided.
2. **Present.** Serve that one database through several surfaces, each its own reason to come back: the list, the map, the host pages, the reels, the weekly picks and, later, an assistant that answers in plain language.

## Core features

Built today (from the aggregator phase), reused as is or with small changes:

| Feature | What the member gets | State |
|---|---|---|
| Listing by date, category, area, venue | Browse what's on, filtered | Built (web and app) |
| Map with "near me" | Find events by where they are | Built; distance must use the venue's point, not the source's |
| Event page | Time, place, price, how to book, link out | Built; when a source lists its tickets the page shows each by name and price, and says "Prices differ" or "See tickets" instead of an amount that only some people pay (District today). Booking opens the organiser's page in the phone's browser tab over the app. An evening event says how to get home by metro, and Directions opens the map app. In the app, Share offers a written plan, a question for someone to come along, or just the link. The link shows a preview in a chat: the title, the day, the place and the picture. A host's link shows the host's name and the picture of their next event that has one |
| "I'm coming" | For a host with no booking page: go on our list, choose what the host may have, then message them on WhatsApp or Instagram | Built; events are added by hand in the admin, from the host's post on its To review page or from nothing. One with a booking page gets Book instead |
| When will you leave? | After saving, booking, "I'm coming" or "I'm going alone": agree a time to leave, and the phone says when it has come. Also "Add to calendar" | Built (app only; When will you leave, below) |
| Weekly picks | Up to five events for the weekend, each with a line on why it suits someone coming alone: a card on Home, a page of their own, and `/picks/<slug>` to paste into WhatsApp | Built; made by hand in the admin. A collection (a festival, a long weekend) is the same thing with its own title and up to 12 events. No push notice yet |
| Staying for a holiday break | When three or more days off come in a row: what is on in Hyderabad on exactly those days, as a card on Home and a choice under When. An event on those days says to check that it is on | Built (app only; Staying for a holiday break, below) |
| Places | Somewhere to go alone on any day: a photo, what is there, what to do on your own, how to get there and what is on near it. One row on Home, a screen, and `/places` | Built; the operator checks and publishes each one (Places, below) |
| List your event | A host pastes their post at `/list-your-event`, sees what we read, and sends it with no account. A private page says what became of it | Built (site only; Events from hosts' posts, below) |
| Ask someone along by name | In Share, a first name turns the link into an invite that opens on the site with that name on it | Built (Asking someone along, below) |
| A game for the table | Three or four people at one table read out what their phones say and solve a small puzzle, at `/table` | Built (site only, with a row on the You tab; A game for the table, below) |
| The passport | A private stamp for every evening they said they went to, and a way to remove each one | Built (app only; The passport, below) |
| Reels | Instagram clips from the host, on the event and in a reel feed; save a reel | Built for events; extend to hosts (a host's reel stays useful after the date) |
| Sources and sync | Eight sources, one of them Lamakaan's own programme, dedupe, categories, areas, geocoded venues | Built; BookMyShow off before launch; Communitie needs a partnership |
| Admin console | Review sync runs, mute rules, fix venues, set start times | Built |
| Sign-in, account, notices, push | Phone sign-in, settings, deletion, inbox | Built; shared with go-together |

To build for launch, in order:

1. **Hosts (organisers).** A host page per organiser: who they are, their Instagram, their upcoming dates, their reels. The organiser is a reference, not a text field.
2. **The newcomer details.** Per host, with per-event overrides. Turnout's differentiator, and what makes a member act:
   - What happens when you arrive alone (who greets you, are you seated or partnered).
   - Skill level and what to bring.
   - Food (vegetarian only, vegetarian available, none), whether alcohol is served, and whether you can just watch or everyone joins in. Plain facts the host gave us, never guessed from a title.
   - How to find them at the door, in one line, with a line of its own for a date when the place changes. On the day it is the first practical thing on the event page. We ask the host again every 60 days, because a landmark that moved is worse than none. The line is about one place, so the host's events anywhere else do not show it.
   - Typical group size, how many come alone, the age and gender mix if the host shares it.
   - Language, and whether the format is structured or free-flowing.
3. **Recurring events (series).** "Every Saturday, 4 pm" is one series with many dates. Members follow a series or a host and hear when the next date is posted.
4. **Saves and follows.** Save an event; follow a host or series. These drive the reminder ("tomorrow, 4 pm") and the "new date from a host you follow" notice. Whoever saved an event, or said they are coming, going alone or have booked, is told when it moves or is called off. The operator calls an event off on its page in the admin.
5. **Reviews and ratings.** After the date, ask members who saved the event or tapped "book": "Did you go?" If yes, a rating and a short review, with questions that serve the next newcomer:
   - Was it newcomer-friendly? (yes, somewhat, no)
   - Did someone welcome you?
   - Would you go again?
   - One line for the next person going alone.

   Reviews attach to the event and roll up to the host and the series: "4.6 from 38 people who went alone". Hosts can reply once. Reviews come from members, never from the operator, which keeps [`go-to-market.md`](go-to-market.md) 7.3 ("curate, do not review") true.
6. **Weekly picks.** Five weekend picks every Thursday, chosen by hand, published in the app, on Instagram and to the WhatsApp Channel. A shareable web page needs no install or sign-in. Built. Each Thursday, on the admin's Picks page:

   1. Make a weekly edition. It starts with the coming weekend's dates; change them if you need to.
   2. Search the listed events in those dates and add three to five.
   3. Write one line for each on why it suits someone coming alone. A line describes the event and never claims a visit.
   4. Put them in order, read the preview, save and publish.
   5. Under the edition, at Ready to post, read the warnings first. Press Copy for WhatsApp and paste it into the Channel. Press Copy caption and Download slides, and post the slides on Instagram in the order of their numbers with that caption. Look at the slides before you post them. We post nothing ourselves.

   A missed week simply shows no card. An event that is muted, delisted, moved out of the dates or started drops out by itself, and the title counts what is left. For a festival's gatherings, each host must have agreed to be listed first.
7. **Attribution.** Every "book" tap is recorded with the channel and a referral code the host can see. The link carries `utm_source=turnout`, so a host sees us in their own numbers too (Luma lists it per guest). Back in the app, the event page asks "Did you book?". The answer is the member's word and many will not answer, so the count is a floor, not a total. This is the evidence organisers will pay for, and the day-90 measure. A host with no booking page gets the same evidence from "I'm coming": show them the count first, and send names and numbers only once they want them and only for the people who agreed.

## Events from hosts' posts

Many hosts announce only on Instagram. The admin's To review page turns such a post into an event. Nothing is public until a person says so.

1. Paste the link, the host's Instagram name, the day it was posted and the caption. The day matters: "this Saturday" and a date with no year count from it.
2. Compare what we read with the caption. The words we relied on are marked. A fact we were not sure of is left empty, and the red lines say why. Look at the post itself too, because a flyer often holds what the caption does not.
3. Look at "Maybe listed already". An event added by hand never merges with a site's listing, so a repeat stays until someone takes one down.
4. Press Check and add, correct the fields, and write one or two lines in our own words. The caption is the host's text and often holds phone numbers, so it is never copied for you. Ctrl+Enter saves.
5. A post with several dates has a button for each, and stays until all are added or you press Done with this post. Reject the rest. Put back undoes a slip.
6. A host may post about one event for weeks. When you are done with a post, its other waiting posts with the same place, day and start are rejected with it, unless one gives any other time, repeats, or you corrected the place, and a line at the bottom says how many. Look at them under Decided if the number surprises you: another session at the same place and time goes too, and Put back returns it.
7. An ad that says "Check where it is" gives a place and never says that it is in Hyderabad. It can be a farm an hour away or a party in another town.

A host can also send a post without us. `/list-your-event` on the site takes the words, a link and the host's name, shows what we read in them, and puts the post here with the badge "Sent from the website". There is a link to it in the footer of every page.

- Anyone can send one, under any name. Open the link and check that the words and the host match before you add it. Rejecting it, or leaving it, never keeps out the host's real post.
- The Link field starts from a link in their words, then from the link they sent. When they sent only an Instagram post and a plain name, it starts empty, because a name can be a stranger's account.
- What they say about finding them starts the field in the form, and what happens when someone comes alone is on the card. Put that one on the host's page once you trust it.
- They get no message from us. Their private page says that it waits, shows the event once it is listed, or says that we did not add it.
- At most 100 wait at a time. One that we did not add is deleted after 60 days.

The page also fills itself. Open "Instagram accounts we read", paste the names or profile links of hosts, and press Add and read. Each account is read then, and once a day early in the morning.

- Check first that the account is in Hyderabad. Three of the first eleven names we were given were not.
- A post waits when it announces a day to come, or when it is new and its day is in doubt. The same words for the same days wait once, and once you add an event, the host's later posts about it stay out unless the time or place is new. The rest is left out, and the page says how many.
- It reads the caption and never the flyer. A post whose date is only in the picture is left out, and so is one that only says "every Sunday", or "this weekend" with no time beside it. Paste those.
- A red line under an account says why it could not be read. Most often the host changed the name.
- "Not read for 2 days" in red beside the title means that the daily reading has stopped. Open it and press Read now on one account: the answer says why.
- When Add and read stops halfway, paste the same names again. It reads the ones that were never read.
- A caption can hold a host's phone number. It is shown on this page only, and nothing of it is public.
- The posts come through a paid service that collects them against Meta's terms, and it can stop any day. Pasting always works.

New hosts come from ads. Once a week we search Meta's Ad Library for things such as "pottery workshop hyderabad" and "flea market hyderabad".

- An ad with a day to come waits with the posts, and its link says "Open the ad". Check the day and the link with care: an ad runs for days, "tomorrow" in it is never filled for you, and some ads lead to an old page. When an ad names another city too, we fill only a day whose own line says Hyderabad, and the card tells you to check.
- Everyone who runs such an ad is under "Hosts found in ads". Open the profile. Follow on Instagram adds the account to those we read and reads it at once. When the ad gave no Instagram name, or a wrong one, type or paste the right one. Not for us takes the row away for good, with their ads that wait and any later ones; Undo takes back the last one.
- After the first search there are about a hundred, and most are not hosts: property sellers, car workshops, sales. With the keyboard, Enter decides and moves to the next row.
- An advertiser can be a private person, and an ad can hold a phone number. Both are shown on this page only.

The link decides what people see. A WhatsApp or Instagram link gives "I'm coming". The host's own booking page (a form, Luma, their site) gives Book.

Not built: following a host by itself, reading pictures or video, reasons for rejecting, changing or deleting a stored post, a message to a host who sent one.

## Asking someone along

Share on an event has "Ask someone along". With a friend's first name typed in, the link in the message opens as their invite.

- The page is `/i/<event>` on the site. A card turns over and shows the name, who asked and the event. Under it are "Say yes on WhatsApp" and the event page.
- "Say yes" opens WhatsApp with a reply written. The friend picks the chat. We are not told, and nor is the sender by us.
- It opens in the browser even on a phone with the app, because the invite is only there.
- The names are in the part of the link after the `#`. A browser does not send that part, so we never have them. The preview in the chat says "You're invited" and the event, and cannot say the name.
- It is no ticket and says so. It has no number and no code. How to get in is on the event page below it.
- Anyone can write any two names of up to 24 letters. It reaches only the people it is sent to. If it is abused, send `/i/` to `/e/` (`src/web/index.ts`); links already sent then open the event.
- The question can be in English, Hindi or Telugu, the last two in Latin letters as in a chat. The phone remembers the pick until sign-out. "Send the plan", the invite page and its reply stay in English. A parent needs another tone, and the page does not know the language.
- Nothing we found shows that a name brings more people out, so we never say so. Once there are 100 "Ask someone along" messages from people who share usage data, take it out if fewer than 10 had a name.

### The Hindi and Telugu words, to check

A person who speaks each language should read these once. They are in `apps/mobile/src/copy/askAlong.ts`. The app uses line A. Line B is there to swap in.

| | What is sent | Word for word |
| --- | --- | --- |
| Hindi A | Priya, saath chalte? The Monsoon Theory, Sat 2 Jan, shaam 7 baje, Phoenix Arena, Hitec City. Nahi hua toh koi baat nahi. | together, (we) go? ... evening 7 o'clock ... not happened, then any matter not |
| Hindi B | Priya, aa sakte? (the same facts) Nahi ho paye toh no tension. | come, (you, polite) can? ... not able to happen, then no tension |
| Telugu A | Priya, kalisi veldama? The Monsoon Theory, Sat 2 Jan, sayantram 7 gantalaki, Phoenix Arena, Hitec City. Kudarakapothe parledu. | together, shall we go? ... evening at 7 hours ... if it does not work out, no problem |
| Telugu B | Priya, meeru kooda vastara? (the same facts) Veelu kakapothe parvaledu. | you (polite) also, will come? ... if not convenient, no problem |

- "Chalte?" without "hain" is how the city says it. A Hindi speaker from the north would write "chalte hain?" or "chalein?".
- Parts of the day in Hindi: subah (morning, before 12), dopahar (afternoon, 12 to 4), shaam (evening, 4 to 8), raat (night, from 8). In Telugu: podduna, madhyahnam, sayantram, ratri.
- Half hours: "7:30 baje" in Hindi, and "7:30 ki" (at 7:30) in Telugu. One o'clock in Telugu is "1 gantaki" (at 1 hour). A start between midnight and 4 stays "12:30 AM", because "Sat raat" is also the night after Saturday.
- With a name the link is called "Invite" in both.

## A game for the table

A link that gets three or four people at one table talking for about 15 minutes. It cannot be played by one person, so whoever starts it asks others to open our site.

- "Start a table" on `/table` gives a random number from 1000 to 9999. The first phone shows that number and a code, and the others scan or type it. Each takes a card, 1 to 4. With three people one takes two cards.
- There are three rounds: Thursday, Friday and Saturday. Four regulars sit in four seats, and each has one drink, then one plate, then one way to come. A card has two facts. All four cards together answer the question and any three do not, so nobody can stay quiet.
- A right answer gives a word. The three words make a line, and then each phone has a question of its own to talk about. Anyone can pass.
- **For a host.** Give each table its own number and print `/table/<number>`: one sheet with the number, the code and how to play. The same number is always the same puzzle, so give a table a new one for the next evening. We checked every number, so none is broken.
- **For the first evening we run ourselves.** Print a sheet for each table. Only people at the tables play, and nobody is sent to talk to other guests. Ask at the end whether they would play again and what was unclear, because we have not yet watched anybody play it.
- Nothing is asked and nothing is kept: no name, no list of tables, no count of tries. The number, the round and the answer are in the address of the page. PostHog sees `/table` like the other pages and nothing under it, so we know how many open the game and not how it goes.
- Not built: phones that follow each other, a timer, points, prizes, payment, other languages, a screen in the app.
- After an answer is out, changing the names, the things or the rules in `src/web/table/` changes the puzzle behind a number. Four phones that load during a release could then differ. They start the round again.

## Staying for a holiday break

On a long festival break many flatmates and colleagues go home. Somebody who moved here and stays can see what is on in the city on those days.

- The breaks of 2027 are Sankranti (14 to 17 January), Good Friday (26 to 28 March), Jagjivan Jayanti (3 to 5 April), Bonalu (31 July to 2 August), Dasara (7 to 10 October) and Deepavali (29 to 31 October). They come from the state's holiday list. 8 October is only an optional holiday, so some people work that day. Bakrid is left out, because its day is known only about ten days before.
- The filter offers the break from 21 days before. Home shows its card from 14 days before, once 3 events are listed for those days. Trade fairs and job drives do not count.
- We do not know which regular events pause for a holiday. So the event page says to check, and nothing says that an event is confirmed.
- For a festival with gatherings of its own, make a collection on the admin's Picks page. From 14 days before the break its card takes the place of this one, whatever time Home opens on.
- Before a break, look at what is listed for those days in the admin and mute what is no event. Greetings and advertisements come in from the sources too, and the card counts them.
- In December, add the breaks of the next year to `packages/contract/holidays.ts` and ship an update of the app. Without that the feature is silent after 31 October 2027.

## Places

Why we have them: [P6](decisions.md). A place is somewhere one person can go on any day. The app's row on Home shows once 6 are published.

### Put places in, and keep them right

1. Import the list. It reads `content/places/hyderabad.json` and makes drafts (`content/places/README.md` has the shape). It never changes the words of a place you have saved or published. On the server, run exactly this. It runs as the app's own user, with the app's settings and database. Run as root, it would store photos the site cannot read.

   ```sh
   sudo systemd-run --pipe --wait --uid=turnout-production --gid=turnout-production \
     -p EnvironmentFile=/etc/turnout/production.env -p WorkingDirectory=/srv/turnout/current \
     /usr/local/bin/bun src/cli.ts places-import --db /data/production/production.db
   ```

2. Open Places in the admin and pick a draft. Read the line against its sources in the file, and against the place's own page.
3. Look at the photo. It must show this place, and the author and the licence must be the ones on its Wikimedia page. If either is wrong, correct `photo` in the file (for another photo, `commons_file` and `file_page` both), release it and import again. A draft takes the new photo and credit and keeps the words you saved. A published place keeps its photo until you unpublish it, so unpublish first, import, look again, and publish.
4. Set the day you checked, save, and publish. A place without a line, the "on your own" text, a check date or a photo cannot be published.
5. After 180 days the list says "Check again". Repeat steps 2 to 4 with today's date. If a place has closed, unpublish it.

An unpublished place leaves the app and the site at once. A phone that saved it for offline use drops it the next time it reads the list.

### What a place may say

- What is there, from a source we can name. No visit, no opinion, no "hidden gem", "must visit" or "best".
- Nothing about being safe. We do not know, and it reads as a promise.
- No hours, no fee and no "open now". The page always says that hours and entry can change.
- At a place of worship, say what the place itself says about dress, shoes, phones and who may enter, in its own plain terms: "The mosque asks for covered shoulders and knees." No view on whether that is right, and no advice on how to feel about it.
- The photo's author, licence and source stay on the page, with "Cropped and resized". So does OpenStreetMap's credit when the point is theirs. The licences require it.

Tests check the words: `test/places.test.ts` reads the site's words and every list in `content/places`, and `apps/mobile/src/copy/copy.test.ts` the app's.

### Later, not built

- Counting views of places. An event opened from a place already counts as "A place to go" in a host's numbers.
- Saving a place.
- Members' reviews of places.
- Places on the map.
- Sponsored places. A place that pays is labelled as paid wherever it shows, and is never mixed in unmarked. Its line follows the same rules.

## When will you leave

One card on the event page in the app, under the ticket, for someone who plans to go. It never comes before the plan and never blocks anything.

- It offers 45 minutes before the start. Two buttons move it by 15 minutes, between 4 hours and 15 minutes before the start.
- "Remind me then" keeps the time and asks for notifications if the phone has not asked yet. After a no the time stays on the page, which says that this phone won't remind them.
- The phone gives the reminder itself, so it works with no signal. On Android it can come up to about an hour after the time, and later still with battery saver on, because the exact minute needs a permission we do not ask for. The card says so there, and the reminder is worded to be true after the start too.
- The reminder says the event, the time they chose, the start and the venue. It never says that somebody goes alone, because it shows on a locked phone.
- Taking back the last plan for the event cancels it. So does an event that is called off or gone. When the start moves, the reminder is cancelled and the card says so and asks again. A move of less than 15 minutes from the start they set it for, or a listing that keeps the day and loses the clock time, is one we tell nobody about: the time stays, and after a small move the reminder says the new start.
- The phone can only act on what it has heard. If the app has not been opened since the change, the old reminder still comes. The server's own notice of a change is what covers that.
- Nobody but the person sees the time. It stays on the phone and goes at sign-out. We count that a time was set or removed, after a yes to usage data, and never which time or event.
- "Add to calendar" opens Google Calendar's form on Android and the event's calendar file on an iPhone. The phone asks for no calendar permission. With no end time, Google's form gets one hour, because it needs an end. The iPhone's file keeps the site's own rule of two hours.
- It has no travel time, no map and no second reminder. We make no claim that it helps people go ([`feature-options.md`](feature-options.md)).

## The passport

After an event, "I went" on its page puts a stamp in the member's passport. The passport is a page in the app, reached from You.

- It is the list of evenings we already kept for them, now where they can see it. Nothing new is stored.
- A stamp has the area, the kind of event and the date. It is made from what is stored about the event, and it stays when the listing is gone.
- It rests on the member's word. We never call it proof of a visit, and nothing is given for it.
- They can remove any stamp. We then forget that they went, and their review of that event goes with it. A review the operator hid or took down keeps its stamp, because removing it would let the same review be posted again. The app then says to write to the grievance officer.
- Only the member sees it. Hosts get totals, as before. A list of evenings can say something about a person's faith, health or politics, so nothing of it is in a notice, and the row in You says only how many evenings.
- We count that the page was opened and that a stamp was removed, after a yes to usage data, and never which event.
- It has no streak, target, reward, sharing or door code ([`feature-options.md`](feature-options.md)). We make no claim that it brings people out.

## Monetisation, later

Nothing is charged at launch. The data model leaves room for it from day one, so adding it is a feature and not a migration.

- **Hosts pay** (first): a labelled featured slot in the list, the map or the weekly picks; a fee per attributed booking once arrivals can be counted; a "partner host" tier with analytics (views, saves, book taps, review summary). Never a price per name or number: Google Play forbids selling personal data, and the notice promises we do not. Charge for the promotion.
- **Members pay** (only with proven repeat use): a supporter tier. Possible contents: early access to the weekly picks, a "plan my weekend" assistant, or go-together places when it returns.
- **Gating rule:** product code asks "may this member or host use this feature", never "are they on plan X". Plans change; features don't. See [`../technical/schema-target.md`](../technical/schema-target.md), pricing and entitlements.

## Measures

- Weekly: book taps per host and channel, attributable arrivals (referral codes), saves, follows, review count and newcomer-friendly share.
- The day-90 bar in [P4](decisions.md).
- Leading signals: the share of members who open the weekly picks, and hosts posting their next date unprompted.

## Rules

- Every listing links to where the member books, or to where the host takes messages. We do not take payment for third-party events.
- A source's terms decide whether we may use it. The source table records that status, and a restricted source is off.
- No first-hand claims by the operator ([`go-to-market.md`](go-to-market.md) 7.3). Reviews are labelled as members' words.
- The venue owns coordinates. Nothing outside the Hyderabad box is shown as exact.
