import type { SkillLevel, TypicalSize } from "@turnout/contract/events";

/** Every user-facing string lives under src/copy. The event page. */
export const event = {
  back: "Back",
  book: (source: string) => `Book on ${source}`,
  bookFallback: "Book",
  bookLabel: (source: string) => `Book on ${source}, opens in your browser`,
  bookLabelFallback: "Book, opens in your browser",
  save: "Save",
  saved: "Saved",
  saveLabel: "Save this event",
  savedLabel: "Saved. Tap to remove it from Saved",
  from: "From",
  ticketLabel: "Ticket",
  host: (name: string) => `Hosted by ${name}`,
  hostLabel: (name: string) => `Hosted by ${name}. Opens the host's page`,
  repeats: (rule: string) => `Repeats ${rule.charAt(0).toLowerCase()}${rule.slice(1)}`,
  repeatsPlain: "This one repeats",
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
  },
  creditPrefix: "Listing from",
  credit: (source: string) => `Listing from ${source}`,
  creditLabel: (source: string) => `Listing from ${source}, opens in your browser`,
  loading: "Loading the event",
  notFound: {
    title: "This event isn't here any more",
    body: "It may have been taken down or the link may be wrong. See what's on instead.",
    action: "See all events",
  },
  openFailed: "We couldn't open that link.",
} as const;
