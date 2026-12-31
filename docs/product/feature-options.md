# Feature options for the guide

Status: options, not commitments. Pick from here after the core in [`guide.md`](guide.md) ships. Each entry says what makes a member think "I should use this", what it costs, and the risk. My picks are at the end.

The test for every option: would it make a good ad by itself? A feature that a 15-second reel can show beats one that needs explaining.

## Arriving alone feels safe

1. **"I'm coming alone" handshake.** The member taps it on an event; the host gets a notice with their first name; someone greets them by name at the door. The ad writes itself: "They knew my name when I walked in." Cost: low (a notice to the host, a host contact). Risk: needs hosts who reply. Works best with partner hosts.
2. **Going-alone count.** "7 people are going alone through Turnout." Counts only, no names or faces, so it is safe and needs no matching. It is the light version of go-together, and it tests the demand for it for free. Cost: low. Risk: a low count is anti-social proof, so show it only above a threshold.
3. **Newcomer-friendly score.** Built from reviews ("was someone there to welcome you?") and shown as a badge and a filter. No other listing site has it. Cost: falls out of reviews. Risk: needs review volume before it means anything.
4. **Women-led and women-only filter**, with reviews that ask about feeling safe. Cost: a tag and one review question. Risk: the claim must come from the host, never from us.

## Planning takes one tap

5. **Weekend planner.** Three questions (mood, area, budget) and three picks come back. It is the first version of the AI layer, and it can start as a rules engine over tags. Cost: medium. Risk: weak picks if the tags are thin.
6. **Surprise me.** One button, one event tonight within 5 km. Cost: low. Risk: none worth naming.
7. **Leave-by time.** "Leave by 6:10 to make it", using travel time from where you are, with a rain note on outdoor events. Cost: medium (a maps API). Risk: API cost per request.
8. **WhatsApp assistant.** Message "what's on this weekend?" to the Turnout number and get picks back in chat, with links. WhatsApp is where Hyderabad already plans. Cost: medium to high (the Meta number exists for sign-in codes; this adds the conversations). Risk: Meta pricing per conversation, and the bot's tone.

## Coming back is rewarded

9. **The Hyderabad passport.** A stamp for each kind of activity you attend, checked by a code the host shows at the door: board games, a run, pottery, a quiz night. Complete a row and get a shareable card. People share it to Instagram, which is free distribution. Cost: medium. Risk: needs the door code from hosts. Built 2026-12-30 without the door, the rows and the card (number 11 of the research list below).
10. **Verified-visit reviews.** A review is marked "went" when the door code was used, like a verified purchase. Cost: low once the passport exists. Risk: none.
11. **Regulars.** After three dates with one host, you are a regular, and the host can see it. An opt-in chat per series can come later. Cost: low for the badge; high for chat (moderation). Risk: chat drags go-together's safety load back in.
12. **Story cards.** "I'm going to Boardrama on Saturday", generated as an Instagram story with the date and a Turnout link. Every share is an ad. Cost: low (an image template). Risk: none.

## Hosts want to be here

13. **Free RSVP pages for small hosts.** Many clubs run on Instagram DMs and Google Forms. Give them an event page, a going list and reminders for free. They move their RSVPs to us, which gives us the supply and makes attendance countable. Cost: high (it is a host product). Risk: support load, and it is a second product. The smallest piece is built (2026-12-24): "I'm coming" on an event with no booking page, and the list the operator takes to the host. The host product stays on hold.
14. **"Welcoming host" badge.** Earned from newcomer reviews, displayed by the host on their own Instagram. A badge hosts want is a backlink to us. Cost: low. Risk: must be earned, never sold.
15. **Host insights.** Views, saves, book taps and the review summary per date. This is the paid partner tier in [`guide.md`](guide.md). Cost: medium. Risk: none.

## Reach new people

16. **New in Hyderabad.** A starter week for people who just moved: seven events across the week, beginner-friendly, near your office. It suits tech-park HR teams onboarding new joiners. Cost: low (a curated list). Risk: none.
17. **Company passes.** Partner with tech-park employers: "new joiner social week" as a perk. Cost: sales time. Risk: B2B cycles are slow.
18. **Happening now map.** At night, the map shows what is on right now and still open. Cost: low (a time filter). Risk: an empty map late on a weekday.
19. **See the room.** Reels in a full-screen vertical feed per area or activity, so people see the vibe before they go. Cost: low (the feed exists). Risk: depends on hosts sending clips.

## My picks

For the first ad campaign, in order:

1. The going-alone count (2) with the "I'm coming alone" handshake (1). Together they are the product's promise made visible.
2. Story cards (12). They turn every member into distribution at almost no cost.
3. Newcomer-friendly score (3) and verified-visit reviews (10), once reviews ship.
4. New in Hyderabad (16), as the onboarding path and the ad angle for people who just moved.

Hold the RSVP product (13) and the WhatsApp assistant (8) until the guide passes the day-90 bar. Both are good bets, and each is a second product.

## What the research of 2026-12-28 changed

Five research passes proposed about forty ideas and a sixth checked them against the sources, the code and our own supply. Supply decided most of it. A local snapshot of 24 December had 151 upcoming events: none with a host, 31 with an end time, 139 with a map point and 83 in the category "other".

Kept, in the order we build them:

1. **Getting home.** The nearest metro station, when the last trains leave, and directions, on the event page. Evidence: Hyderabad Metro prints [23:00 for the Red and Blue Lines and 23:35 for the Green Line](https://hmrl.co.in/train-timings/), while [a newspaper says 23:00 for all of them](https://www.siasat.com/hyderabad-metro-timings-revised-last-train-at-1100-pm-3290451/amp). We use the earlier. Nothing shows that such a line raises attendance.
2. **Send the plan, or ask someone.** Two short messages behind Share. Evidence: in a study of 583 women commuters in Hyderabad, [family opinion shaped how safe public transport felt](https://doi.org/10.1177/03611981251339176). It is about transport, so the step to an evening out is ours.
3. **The price for one person.** Some party listings sell women's, men's and couples' tickets, and we show the lowest as "From". Evidence: [one District listing](https://www.district.in/events/firefly-nye-27-3-stage-mega-bash-the-hub-hocpity-dec31-2026-buy-tickets) had 2,499, 3,499 and 5,499 on 28 December. District is 14 of the 151 events.
4. **Weekly picks.** Built 2026-12-28 ([`guide.md`](guide.md), core feature 6). Five events chosen by a person, with one plain line each. The same format carries festivals and long weekends, and a festival edition needs hosts who said outsiders are welcome. Evidence: [Partiful's feed is picked by hand by one of its team](https://www.marketingbrew.com/stories/2026/03/09/partiful-marketing-strategy-organic-mentions-the-pitt). That shows the practice exists, not that it brings people back.
5. **Changed or called off.** Built 2026-12-28. A notice when the time or place of an event someone plans to go to moves or it is called off, and a line on its page and in Saved. Evidence: [reviews of BookMyShow in the App Store](https://itunes.apple.com/in/rss/customerreviews/page=1/id=405894842/sortby=mostrecent/json) tell of people arriving to find nobody there. They are single complaints, not a rate.
6. **What the evening is like, and how to find us.** Food, alcohol, whether you must take part, and what to look for at the door, all from the host. Evidence: [some Hyderabad hosts choose a setting without alcohol](https://www.siasat.com/hyderabad-weekends-are-changing-and-its-not-about-cafes-anymore-3470395/) while others meet in bars. It shows nothing until hosts are entered.
7. **Places.** About 20 checked places to visit alone, each leading to what is on nearby. Evidence: solo visitors to [one US gallery enjoyed it about as much as those with company](https://today.umd.edu/dont-say-no-solo-aa35d090-f9f6-4561-b094-23115a7d3efe). We found no measured demand in Hyderabad.
8. **When will you leave?** Built 2026-12-28, from the reserve ([`guide.md`](guide.md), When will you leave). Someone with a plan agrees a time to leave, and the phone says when it has come. The evidence is mixed and none of it is about going out:
   - For: asking people to write down a date and a time for a free flu shot [raised the share who came by 4.2 points](https://doi.org/10.1073/pnas.1103170108) (Milkman and others, 2011). Asking for the date alone had no clear effect. So we ask for a time on the clock.
   - Against: [planning prompts did not raise gym visits](https://doi.org/10.1016/j.jhealeco.2018.09.002) (Carrera and others, 2018), a habit that repeats.
   - So neither the app nor the listing claims that it helps anybody go, and we do not read a rise in attendance as proof. It has to earn its place as a plain reminder. "Leave-by time" above, which works the time out from the traffic, is another feature and is not built.
9. **Staying in the city for the holiday.** Built 2026-12-28 ([`guide.md`](guide.md), Staying for a holiday break). What is on in Hyderabad on the days of a long break. The evidence is weak:
   - The state's bus company [ran 6,431 extra services for Sankranti 2026](https://telanganatoday.com/opinion-when-hyderabad-goes-home-the-citys-two-address-lives). It shows that many leave. It says nothing about those who stay.
   - Nobody has measured how many stay, or whether they want to go out. So the app makes no claim about them.
   - Supply is thin. The snapshot of 24 December has 7 listings on 14 to 17 January 2027. One is a trade listing, which we do not count. Of the other 6, two are a greeting and an advertisement for a stream, and a third gives no sign of what it is.
10. **List your event.** Built 2026-12-30 ([`guide.md`](guide.md), Events from hosts' posts). A host pastes their post on the site and a person checks it. Evidence: [hyderabad2go.in](https://hyderabad2go.in/submit-event) and [hyderabadhome.com](https://hyderabadhome.com/submit-your-event/) list for free after a review, and both ask for an email and a phone number. We ask for neither. Nothing we found shows that such a page brings events in.
11. **The passport, without the door.** Built 2026-12-30 ([`guide.md`](guide.md), The passport). "I went" stamps a private page that shows the evenings we already kept, and each can be removed. The evidence is about its shape, not its effect:
   - In a study of Foursquare, [75% of 14,297 check-ins did not match where the phone was](https://people.cs.uchicago.edu/~ravenben/publications/pdf/foursquare-hotnets13.pdf). So nothing is given for a stamp, and there is nothing to cheat for.
   - Japanese railway stations have had [free stamps for travellers since at least 1931](https://en.wikipedia.org/wiki/Eki_stamp). It shows the habit lasts. Nothing we found shows that a stamp makes people go out more, so we never say so.
   - Left out: a sign or code at the door, any use of location, a "was there" label for others, rewards, completed rows, an image to share, stamps for places and counts of arrivals. The sign can come once ten listed events have a host who asks what the app brings, the domain and name are final, and app links work on a real phone.
12. **Ask someone along by name.** Built 2026-12-30 ([`guide.md`](guide.md), Asking someone along). A first name in Share makes the link open as an invite with that name.
   - Evidence: [an Indian seller of invitations](https://livinginvites.in/) offers a link with each guest's own name and a reply over WhatsApp. It shows that the format is sold. [WhatsApp's own help](https://faq.whatsapp.com/5913398998672934) says a `wa.me/?text=` link shows a list of contacts to choose from. Nothing shows that a name brings more people to an evening out.
   - Risk: [text put on a page through its address can be used to deceive](https://owasp.org/www-community/attacks/Content_Spoofing). So a name is letters only, and the page says that the sender typed it.
   - Left out: a drawn picture for the preview, telling the sender it was opened, a No button, several names, contacts, themes and a word filter.
13. **A game for the table.** Built 2026-12-31 ([`guide.md`](guide.md), A game for the table), from issue 126. Three or four phones, one puzzle that nobody can solve without the others.
   - Evidence for a task that needs talk: in a study of Pokemon Go raids, [75% of the 510 players asked](https://faculty.washington.edu/aragon/pubs/PoGoRaids_CHI2019.pdf) had played with people they did not know, and some still reported no social contact. A shared job puts people side by side and does not make them speak. So here each phone holds a part that only its reader can say.
   - Evidence for the questions at the end: pairs given [questions that slowly become more personal](https://ggia.berkeley.edu/practice/36_questions_for_increasing_closeness) felt closer than pairs given small talk. The source warns that it may not hold in every culture. Ours stay light, so we cannot borrow that result.
   - What we do not claim: that it makes friends, brings people out or spreads. We found no measured rate of lasting friendships for any product of this kind, and nobody has played this one yet.
   - No prize, winner or stake. Telangana's gaming law is strict about money risked on a result, even in a game of skill.
   - Left out: accounts, phones that follow each other, a record of tables, timers, points, venues, a daily puzzle and a screen in the app. The hunt with a cafe and printed cards from the issue stays an evening to run by hand.
14. **Ask in the words you would use.** Built 2026-12-31 ([`guide.md`](guide.md), Asking someone along). The question in Share can be in English, Hindi or Telugu, in Latin letters.
   - What we do not claim: that more people send it, or that more say yes. We found no measurement of either, so no text of ours says so.
   - What was checked: the main words against pages for learners ([Telugu "veldaama"](https://app.matladu.in/library/pattern/pat-shall-we), [Hindi "baje"](https://hinglish-vinglish.com/blog/days-of-the-week-and-time-in-hindi)) and [how the city drops "hai"](https://explohyd.com/hyderabad-specials/dialect.html). No speaker has read the lines yet.
   - Left out: Telugu and Devanagari script, machine translation, a language for the plan and for the invite page, more languages.

Dropped, with the reason:

- "How will you get there?": the evidence is about voting and the gym, and Getting home and Directions answer the useful half of it.
- Your first three, give it three, near work or home every week: they need weekly events with real hosts, and we have none yet.
- First-timers' date: needs the same hosts. An operator can try it in the newcomer note.
- Ask for a small job: needs hosts who agree, and hands over names a second time.
- Expected versus felt: asks for feelings before it gives anything.
- One small mission: it encourages approaching strangers, and the risk falls on women.
- Missed it? Here's the next one: a small effect, and it needs better tags and series.
- A private diary: empty for months, and close to a location history. The passport (11) has no text to write, no row in You while it is empty, and shows only what we already kept.
- Cards worth posting: spreads the word but does not help the first member. It stays as option 12.
- Because you liked this: needs history and tags we do not have.
- A turnout estimate: needs counts from hosts after each date.
- Say what went wrong, and see what was done: too few reports at launch. The grievance contact and review reports cover it.
- In town from this date to that date: the weakest evidence, and Home already filters by day.
- A comfort score, saved places and a sponsored spot: the score reads as a safety promise, and the other two need users first.
- Parts of kept ideas: a "home by metro" filter (four in five events have no end time), a sold-out waiting list (no source says), an estimated booking fee (we would invent it), and polls or friends' answers (data about people who are not members).
