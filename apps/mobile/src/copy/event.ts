import { ALCOHOL_LABELS, FOOD_LABELS, type SkillLevel, TAKING_PART_LABELS, type TypicalSize } from "@turnout/contract/events";
import type { ShareFacts } from "@/model/shareDrafts";

/** Every user-facing string lives under src/copy. The event page. */
export const event = {
  back: "Back",
  book: (source: string) => `Book on ${source}`,
  bookFallback: "Book",
  bookLabel: (source: string) => `Book on ${source}, opens the booking page`,
  bookLabelFallback: "Book, opens the booking page",
  save: "Save",
  saved: "Saved",
  saveLabel: "Save this event",
  savedLabel: "Saved. Tap to remove it from Saved",
  share: "Share this event",
  shareMessage: (title: string, when: string, url: string) => `${title}, ${when}. ${url}`,
  /** The messages behind Share. Each is one whole template, so another language can order the facts its own way. */
  send: {
    draft: { plan: "Send the plan", ask: "Ask someone along", link: "Just the link" },
    choose: "What to send",
    hint: "Change anything you like. We don't see or keep it.",
    message: "Your message",
    empty: "Write something first, or send just the link.",
    action: "Send",
    plan: ({ title, when, place, map, host, ends, station, url }: ShareFacts) =>
      [
        `I'm going to ${title}`,
        when,
        place,
        map && `Map: ${map}`,
        host && `Hosted by ${host}`,
        ends && `Ends ${ends}`,
        station && `Nearest station: ${station}`,
        url,
      ]
        .filter(Boolean)
        .join("\n"),
    ask: ({ title, when, venue, url }: ShareFacts) =>
      `I'm thinking of going to ${title} on ${[when, venue].filter(Boolean).join(", ")}. Want to come? No stress if not.\n${url}`,
    /** The question again with a first name on it, for a link that opens as their invite. */
    invite: (to: string, facts: ShareFacts, link: string): string => `${to}, ${event.send.ask({ ...facts, url: `Your invite: ${link}` })}`,
    name: "Their first name",
    nameHint: "Optional. Puts their name on an invite.",
    nameKept: "Their name goes in the link, with yours if we have it. The link doesn't send either to us.",
    nameRefused: "Letters only, please.",
    seeInvite: "See the invite",
  },
  soldOut: "Sold out",
  /** What a screen reader hears for one ticket. */
  ticketRow: (name: string, amount: string, soldOut: boolean) => `${name}, ${amount}${soldOut ? ". Sold out" : ""}`,
  ticketLabel: "Ticket",
  host: (name: string) => `Hosted by ${name}`,
  hostLabel: (name: string) => `Hosted by ${name}. Opens the host's page`,
  repeats: (rule: string) => `Repeats ${rule.charAt(0).toLowerCase()}${rule.slice(1)}`,
  repeatsPlain: "This one repeats",
  followSeries: "Follow this series",
  followingSeries: "Following this series",
  followSeriesLabel: "Follow this series. New dates come to you",
  followingSeriesLabel: "Following this series. Tap to stop following",
  tagsLabel: "Tags",
  goingAlone: {
    title: "Going alone",
    skill: "Skill level",
    bring: "What to bring",
    size: "Usually",
    languages: "Language",
    skillLevel: {
      none_needed: "No experience needed",
      beginner: "Beginners welcome",
      mixed: "Mixed levels",
      experienced: "For people with some experience",
    } satisfies Record<SkillLevel, string>,
    typicalSize: {
      small: "A small group",
      medium: "A medium-sized crowd",
      large: "A big crowd",
    } satisfies Record<TypicalSize, string>,
    findThem: "How to find them",
    food: "Food",
    drinks: "Drinks",
    takingPart: "Taking part",
    /** The site says the same words, so they are in the contract. */
    foods: FOOD_LABELS,
    alcohols: ALCOHOL_LABELS,
    takingParts: TAKING_PART_LABELS,
  },
  /** The photo is the source's too, so it is named with it. */
  creditPrefix: (photo: boolean) => (photo ? "Listing and photo from" : "Listing from"),
  credit: (source: string, photo: boolean) => `${photo ? "Listing and photo from" : "Listing from"} ${source}`,
  creditLabel: (source: string, photo: boolean) => `${photo ? "Listing and photo from" : "Listing from"} ${source}, opens the listing`,
  /** When the source last printed the event. Past 3 days it says what that means. */
  checked: (days: number) => {
    const when = days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
    return days > 3 ? `Checked ${when}. It may have changed, so check before you go.` : `Checked ${when}`;
  },
  calledOff: "Called off. This event is not happening.",
  /** What moved, for someone we told. Each is one whole line. */
  change: {
    time: (was: string, now: string) => `Was ${was}, now ${now}`,
    place: (was: string, now: string) => `Was at ${was}, now at ${now}`,
    backOn: "This event is on again.",
  },
  /** An event added for a host with no site: the credit is the host's own WhatsApp or Instagram. */
  hostCreditPrefix: "Details from the host's",
  hostCreditLabel: (app: string) => `Details from the host's ${app}, opens ${app}`,
  /** The words about getting home are the site's too: `@turnout/contract/gettingHome`. */
  directions: "Directions",
  directionsLabel: (place: string) => `Directions to ${place}, opens your map app`,
  directionsLabelFallback: "Directions to the venue, opens your map app",
  metroTimingsLabel: "Metro timings, opens the metro's own page",
  loading: "Loading the event",
  notFound: {
    title: "This event isn't here any more",
    body: "It may have been taken down or the link may be wrong. See what's on instead.",
    action: "See all events",
  },
  openFailed: "We couldn't open that link.",
} as const;
