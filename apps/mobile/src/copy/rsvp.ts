import { HOST_APP_NAMES, type HostApp } from "@turnout/contract/hostLink";

/** "the host" when the event names none. */
const the = (host: string | null) => host ?? "the host";
const The = (host: string | null) => host ?? "The host";

/** Every user-facing string lives under src/copy. "I'm coming" to an event whose host has no booking page. */
export const rsvp = {
  action: "I'm coming",
  noPage: "There's no booking page for this one. Tell us you're coming, then message the host.",
  noPageMessage: "There's no booking page for this one. Message the host to join.",
  coming: "You're on our list",
  notShared: (host: string | null, app: HostApp) =>
    `We won't send ${the(host)} your details from this list.${app === "whatsapp" ? " If you message them on WhatsApp, they can see your number." : ""}`,
  shared: (host: string | null) => `If ${the(host)} wants to know who's coming, we'll send them your details.`,
  passed: (host: string | null) => `${The(host)} has your details. If your plans change, tell them too.`,
  notBooked: (host: string | null) => `This isn't a booking. Message ${the(host)} to check there's room.`,
  open: (app: HostApp) => `Message on ${HOST_APP_NAMES[app]}`,
  openLabel: (app: HostApp, host: string | null) => `Message ${the(host)}, opens ${HOST_APP_NAMES[app]}`,
  change: "Change what's shared",
  undo: "I can't come",
  failed: "We couldn't save that. Try again.",
  /** The first message in a WhatsApp chat with the host, which the person can edit before sending. */
  firstMessage: (title: string, when: string) => `Hi, I found ${title} (${when}) on Turnout. I'd like to come. Is there room?`,
  form: {
    title: "I'm coming",
    loading: "Loading",
    question: (host: string | null) => `Can we give ${the(host)} your details?`,
    why: (host: string | null) => `If ${the(host)} wants to know who's coming, our team sends them this, for this event only.`,
    number: (last4: string) => `Your number ending ${last4}`,
    instagram: "Your Instagram (optional)",
    instagramHelp: "It helps the host know who's writing to them. We delete it when the event starts.",
    badHandle: "That doesn't look like an Instagram name. Type it as it shows on your profile, or leave it empty.",
    share: "Yes, share my details",
    dontShare: "No, don't share",
    either: "Either way you're on our list and the event is in Saved. It isn't a booking and doesn't hold a spot.",
    closed: "This list is closed. The event has started, or it can be booked on a page now.",
    gone: "This event isn't here any more",
    goneBody: "It may have been taken down. See what's on instead.",
    seeEvents: "See all events",
  },
} as const;
