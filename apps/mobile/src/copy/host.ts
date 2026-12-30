import { ALCOHOL_LABELS, FOOD_LABELS, type SkillLevel, TAKING_PART_LABELS, type TypicalSize } from "@turnout/contract/events";

/** Every user-facing string lives under src/copy. The host page and the "Going alone" facts it shares with the event page. */
export const host = {
  loading: "Loading the host",
  follow: "Follow",
  following: "Following",
  followLabel: (name: string) => `Follow ${name}`,
  followingLabel: (name: string) => `Following ${name}. Tap to stop following`,
  instagram: "Instagram",
  website: "Website",
  share: "Share",
  shareLabel: (name: string) => `Share ${name}`,
  shareMessage: (name: string, url: string) => `${name}, on Turnout: ${url}`,
  linkLabel: (what: string) => `${what}, opens in your browser`,
  reviews: "What members say",
  repeats: "Repeats",
  goingAlone: "Going alone",
  skill: {
    none_needed: "No experience needed",
    beginner: "Beginner-friendly",
    mixed: "Mixed levels",
    experienced: "For people with experience",
  } satisfies Record<SkillLevel, string>,
  size: {
    small: "Usually a small group",
    medium: "Usually a medium-sized group",
    large: "Usually a big crowd",
  } satisfies Record<TypicalSize, string>,
  food: FOOD_LABELS,
  alcohol: ALCOHOL_LABELS,
  takingPart: TAKING_PART_LABELS,
  bring: (what: string) => `Bring: ${what}`,
  languages: (list: string) => `In ${list}`,
  upcoming: "Upcoming dates",
  noDates: "No dates posted yet. Follow to hear first.",
  datesFailed: "We couldn't load the dates.",
  notFound: {
    title: "This host isn't here any more",
    body: "They may have no events listed right now. See what's on instead.",
    action: "See events",
  },
} as const;
