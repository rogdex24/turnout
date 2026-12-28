import { LOW_PRICE, NEAR_RADIUS_KM, type PromptName } from "@/model/homeFilters";

/** Every user-facing string lives under src/copy. The Events tab. */
export const home = {
  wordmark: "Turnout",
  city: "Hyderabad",
  title: "What's on",
  near: {
    off: "Location is off on this phone. Turn it on in the phone's settings to see what is near you.",
    not_found: "We couldn't find where you are. Try again in a moment.",
  },
  days: {
    today: "Today",
    tomorrow: "Tomorrow",
    events: (count: number) => (count === 1 ? "1 event" : `${count} events`),
    loading: "Finding events",
  },
  from: "From",
  host: (name: string) => `by ${name}`,
  /** What a screen reader hears for an event card: title, category, time, place, distance, host, badges, price. */
  cardLabel: (parts: {
    title: string;
    category: string;
    when: string;
    place: string | null;
    distance: string | null;
    host: string | null;
    badges: string[];
    price: string | null;
  }) =>
    [
      `${parts.title}, ${parts.category}.`,
      `${parts.when}${parts.place ? ` at ${parts.place}` : ""}.`,
      parts.distance ? `${parts.distance} away.` : null,
      parts.host ? `Hosted by ${parts.host}.` : null,
      parts.badges.length > 0 ? `${parts.badges.join(", ")}.` : null,
      parts.price ? `${parts.price}.` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" "),
  empty: {
    title: "Nothing here yet",
    body: "New events are added every day. Check back soon.",
    narrowed: "Nothing matches",
    /** One choice let go of brings some back. `what` is that choice in the words of the sheet. */
    without: (what: string, count: number) => `Without "${what}" there ${count === 1 ? "is 1 event" : `are ${count} events`}.`,
    drop: (what: string) => `Remove "${what}"`,
    clear: "Clear filters",
  },
  /** The one control over the list. */
  control: {
    filters: "Filters",
    found: (count: number, near: boolean) =>
      `${count === 1 ? "1 event" : `${count} events`} ${near ? `within ${NEAR_RADIUS_KM} km` : "in Hyderabad"}`,
    label: (choice: string, found: string) => `Showing ${choice}. ${found}. Change filters.`,
    remove: (what: string) => `Remove ${what}`,
    back: (when: string) => `Back to ${when.charAt(0).toLowerCase()}${when.slice(1)}`,
    /** Home opened on a wider time by itself. */
    few: (count: number, when: string) =>
      `${count === 0 ? "Nothing" : count === 1 ? "Only 1 event" : `Only ${count} events`} left for this weekend, so this shows ${when}.`,
    wider: { week: "the next 7 days", any: "every date" },
  },
  prompts: {
    title: "Or start from here",
    rows: {
      tonight: { say: "I'm free tonight", means: "Today, after 5 pm" },
      afterWork: { say: "After work tomorrow", means: "Tomorrow, after 5 pm" },
      west: { say: "Around Kondapur and Gachibowli", means: "This weekend, with Madhapur and Hitec City" },
      cheap: { say: "Without spending much", means: `This weekend, free or up to ₹${LOW_PRICE}` },
      nightOut: { say: "A night out", means: "This weekend after 5 pm: music, comedy, plays, clubs" },
      make: { say: "Make something", means: "Workshops this weekend" },
    } satisfies Record<PromptName, { say: string; means: string }>,
    places: { say: "Places to go on your own", means: "No event needed" },
  },
  card: {
    more: (count: number) => `${count} more here at the same time`,
  },
  trade: "Trade fairs, job drives and sales",
} as const;
