/**
 * What deleting an account erases and what it keeps. One list, two places: the app's delete screen and the site's
 * `/delete-account` page (the store deletion URL). The lists follow docs/technical/data-map.md and `eraseMember` in
 * src/social/deletion.ts. The phone number is named once, as kept only if the account was banned.
 */
export const DELETION_ERASED = [
  "Your phone number and your first name",
  "Your saved events and reels, and the hosts and series you follow",
  "The events you said you were going to alone, and whether you asked us to tell the host",
  "Whether you told us you booked an event",
  "The events you said you were coming to, and what you let the host have",
  "The events you said you went to, and your reviews",
  "Your notifications and the phones signed in to your account",
  "The last place your phone gave us",
  "A photo, gender or handle you gave an earlier version of the app",
] as const;

export const DELETION_KEPT = [
  "A record that you agreed to our notice. It stays for one year under a number that doesn't name you.",
  "The booking links and host chats you opened, as counts that don't name you.",
  "Counts of how often events, hosts and reels were opened, with no end date, and what was typed in search, for one year. Your account is not on them.",
  "If our team did something with your account, such as suspending it or deleting it for you: the record of that. It stays for one year under a number that doesn't name you.",
  "Details a host already has because you agreed to share them. We ask hosts to delete them after the event, but we can't do it for them.",
  "If you shared usage data: what was already sent to PostHog, under your account number. You can write to the grievance officer to have it removed.",
  "An event you sent us on our website, because it is not tied to your account. You can write to the grievance officer to have it removed.",
  "A scrambled one-way form of your phone number, only if the account was banned. It cannot be turned back into the number.",
] as const;
