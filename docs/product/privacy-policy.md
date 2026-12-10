# Turnout privacy notice

Version 2026-12-10.

This is the notice a person agrees to when they sign in. The text below is the same text the app shows (`GET /config`) and the site serves at `/privacy`, which is the privacy URL given to the app stores. `packages/contract/app/notice.ts` is the source; `test/privacyPage.test.ts` fails if this file, the site page and the contract drift apart. When the text changes, change the version in the contract and here together: a new version asks everyone to agree again.

Turnout is a guide to events in Hyderabad you can go to alone. This notice says what we keep about you and why.

What we keep: your phone number, your first name, and what you do in the app: the events you save, the hosts and series you follow, the booking links you open, the events you say you went to, the reviews you write and any report you make. If an earlier version of the app asked you for your gender, a photo or an Instagram or LinkedIn handle, we keep what you gave until you delete your account. We no longer ask for them.

Why: your phone number is how you sign in. Your saves and follows let us remind you before an event and tell you when a host you follow posts a new date. We count the booking links you open so a host can see how many people Turnout sent them; hosts see totals, never who. Saying you went to an event lets you review it.

Who sees it: the operator, who runs the service. If you review an event, your review, your rating and your first name are shown publicly on that event and its host's page. Nobody else sees your phone number, your saves or your follows. We do not sell your data and we do not show advertising.

Who helps us: your sign-in code is sent through WhatsApp, a service of Meta, so Meta handles your phone number to deliver that message. If you are banned, we keep a one-way scrambled form of your phone number so the ban holds; it cannot be turned back into the number. Reels are shown through Instagram's own embed, so when you open the Reels tab your phone loads them from Instagram, also a service of Meta, which sees your device's IP address and the reels you view.

How long: your details, saves, follows and reviews stay until you delete your account. After you delete your account, the booking links you opened stay as counts that do not name you, and a record that you agreed to this notice stays for one year, under a number that does not name you.

Your choices: you can change your first name in the app, and you can delete your account in Settings at any time. You can also write to the grievance officer below to ask what we hold about you or to ask us to correct it.

## Grievance officer

The name, address, email and phone come from the `GRIEVANCE_NAME`, `GRIEVANCE_ADDRESS`, `GRIEVANCE_EMAIL` and `GRIEVANCE_PHONE` settings. Production refuses to start without them. The app's grievance screen and the site's `/privacy` page show the same block.
