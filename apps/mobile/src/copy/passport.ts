import type { PassportCounts } from "../model/passport";

const evenings = (n: number) => (n === 1 ? "1 evening" : `${n} evenings`);

/** The passport: a stamp for every evening the person said they went to. */
export const passport = {
  title: "Your passport",
  evenings,
  /** "5 evenings, 3 kinds, 4 parts of the city". One kind or one part is no news, so it is left out. */
  summary: ({ evenings: n, kinds, areas }: PassportCounts) =>
    [evenings(n), kinds > 1 && `${kinds} kinds`, areas > 1 && `${areas} parts of the city`].filter(Boolean).join(", "),
  /** On a stamp whose event has no area. */
  city: "Hyderabad",
  foot: "Only you see this page. Hosts get totals.",
  loading: "Loading your passport",
  empty: {
    title: "No stamps yet",
    body: "Go to something, then tap I went on its page.",
    action: "See what's on",
  },
  /** On the event page, under the stamp that just landed. */
  fresh: {
    stamped: "Stamped",
    line: "In your passport. Only you see it.",
    see: "See your passport",
  },
  sheet: {
    open: "Open the event",
    remove: "Remove",
    ask: "Remove this? We also forget that you went, and delete your review if you wrote one.",
    keep: "Keep it",
    refused: "This one can't be removed here. Write to the grievance officer.",
    failed: "We couldn't remove that. Try again.",
  },
} as const;
