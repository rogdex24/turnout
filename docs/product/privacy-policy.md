# Turnout privacy notice

Version 2026-12-23.

This is the notice a person agrees to when they sign in. The text below is the same text the app shows (`GET /config`) and the site serves at `/privacy`, which is the privacy URL given to the app stores. `packages/contract/app/notice.ts` is the source; `test/privacyPage.test.ts` fails if this file, the site page and the contract drift apart. When the text changes, change the version in the contract and here together: a new version asks everyone to agree again.

Turnout is a guide to events in Hyderabad you can go to alone. This notice covers the Turnout app and website. It says what we keep about you, why, who sees it, how long we keep it and what you can do about it. Turnout is for people aged 18 and over.

What we keep: your phone number, your first name, and what you do in the app: the events you save, the hosts and series you follow, the reels you save, the booking links you open, whether you tell us you booked, the events you say you are going to alone, the events you say you went to and the reviews you write. If you allow notifications, we keep the push address your phone gives us. If an earlier version of the app asked you for your gender, a photo or an Instagram or LinkedIn handle, we keep what you gave until you delete your account. We no longer ask for them.

Why: your phone number is how you sign in. Your saves and follows let us remind you before an event and tell you when a host you follow posts a new date. We count the booking links you open, and the bookings you tell us about, so a host can see how many people Turnout sent them; for this we give hosts totals, never names. Saying you went to an event lets you review it.

Going alone: when you say you are going alone to an event, the event shows how many people are going alone through Turnout. It shows a number only, never names, and only once at least two people are. If you also choose to tell the host, our team passes your first name to the host's team for that event only, from 24 hours before it starts, so someone can greet you. Hosts have no Turnout account and never see your phone number. We do not keep the name for the host after the event ends, and you can change your choice in the app until then.

Booking: booking pages belong to the host or to a ticket site, and they open in your phone's own browser. The link says that the visit came from Turnout, not who you are. If you book, the host or the ticket site has the details you type there, and may see next to them that you came from Turnout. We cannot see what you type or pay there, or whether you finish. That is why the app asks you if you booked, and you do not have to answer.

Who sees it: the operator, who runs the service. If you review an event, your review, your rating and your first name are shown publicly on that event and its host's page. Nobody else sees your phone number, your saves or your follows. We do not sell your data and we do not show advertising.

On the website: when you open a booking link on our website, we set a cookie that holds a random number, used only on those links, so we can tell repeat clicks apart without knowing who you are. It lasts one year.

Usage data: crash reports and usage counts are off until you turn on Share usage data on the You tab. When it is on, the app sends crash reports to Sentry and a short list of actions to PostHog: opening the app, viewing or saving an event, opening a booking page, following a host and posting a review, with the event or host involved. Neither gets your name or phone number. Turning it off stops both at once.

Who helps us: your sign-in code is sent through WhatsApp, a service of Meta, so Meta handles your phone number to deliver that message. Notifications go through Expo and Google's Firebase Cloud Messaging, which get your phone's push address and a short message with no name in it. If you are banned, we keep a one-way scrambled form of your phone number so the ban holds; it cannot be turned back into the number. Reels are shown through Instagram's own embed, so when you open the Reels tab your phone loads them from Instagram, also a service of Meta, which sees your device's IP address and the reels you view.

How long: your details, saves, follows, going-alone choices and reviews stay until you remove them or delete your account. What you told us about a booking stays until you delete your account; you can change it in the app until the event starts. A push address goes when you sign out of that phone. After you delete your account, the booking links you opened stay as counts that do not name you, and a record that you agreed to this notice stays for one year, under a number that does not name you.

Your rights: under India's Digital Personal Data Protection Act, 2023, you can ask what we hold about you, ask us to correct it or erase it, withdraw your consent, and name someone to act for you if you cannot. You can change your first name in the app, and you can delete your account on the You tab at any time; deleting it is how you withdraw your consent. For anything else, write to the grievance officer below. We acknowledge a complaint within 24 hours and answer within 15 days. If you are not satisfied with the answer, you can complain to the Data Protection Board of India.

## Grievance officer

The name, address, email and phone come from the `GRIEVANCE_NAME`, `GRIEVANCE_ADDRESS`, `GRIEVANCE_EMAIL` and `GRIEVANCE_PHONE` settings. Production refuses to start without them. The app's grievance screen and the site's `/privacy` page show the same block.

## Why the notice says what it says

Notes for whoever edits the text. They are not part of the notice.

- Store rules. Apple asks that the policy say what is collected, how, every use, how long it is kept and how to withdraw consent or ask for deletion, and that the app link to it (App Review Guidelines 5.1.1(i), https://developer.apple.com/app-store/review/guidelines/#data-collection-and-storage). Apps that create accounts must offer deletion in the app (5.1.1(v)). Google Play asks for the same in the privacy policy and the Data safety form (https://support.google.com/googleplay/android-developer/answer/10144311).
- India. The Digital Personal Data Protection Act, 2023 (https://www.meity.gov.in/data-protection-framework) gives the rights named in the notice: access (section 11), correction and erasure (section 12), grievance redressal (section 13) and nomination (section 14), and the right to complain to the Data Protection Board. The DPDP Rules, 2025 were notified on 13 November 2025 (https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251117695301.pdf). The notice rule (Rule 3) and the rights and grievance rules (Rule 14, at most 90 days to answer) apply from May 2027; the notice is written to meet them now, and the 15 days it promises is inside both limits.
- The 24 hours and 15 days come from the Information Technology (Intermediary Guidelines and Digital Media Ethics Code) Rules, 2021, rule 3(2), which asks a platform that hosts what its users post (here, public reviews) to name a grievance officer, acknowledge a complaint within 24 hours and resolve it within 15 days (press release: https://pib.gov.in/PressReleasePage.aspx?PRID=1700749; the 2022 amendment kept 15 days for other complaints and set 72 hours for some removal requests).
- Age. The Act needs a parent's verifiable consent for anyone under 18 (section 9). Turnout does not ask for one, so the notice says the app is for people 18 and over, and the store listings set an adult audience. There is no age question at sign-in, so nothing claims the age is checked.
- Old profile data. `POST /me/photo` and the `member_private` columns for gender and photo still exist, so a photo or gender given to an earlier build stays until the account is deleted. The sentence about it stays while those columns do.
- Going alone. The count and the host handshake follow the shared names in `docs/technical/data-map.md` (`going_alone`). If the window or the threshold changes in code, change the notice, the data map and the store forms in one commit.
- Booking. The app opens booking pages in the system browser tab (`apps/mobile/src/api/browser.ts`), which gives us nothing back. If a booking page ever opens in a web view of ours, or a link carries anything about the person, change the notice and the store forms first.
- Terms of use are a separate document (`docs/product/terms.md`, served at `/terms`). They hold the review rules; this notice holds only what is done with data.
