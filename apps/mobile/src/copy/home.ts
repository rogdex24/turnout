/** Every user-facing string lives under src/copy. The Events tab. */
export const home = {
  wordmark: "Turnout",
  city: "Hyderabad",
  title: "What's on",
  window: { label: "When", weekend: "This weekend", upcoming: "Upcoming" },
  areas: { label: "Area", all: "All areas" },
  chips: { label: "Filters", solo: "Solo-friendly", beginner: "Beginner-friendly", welcoming: "Welcoming to newcomers" },
  days: {
    today: "Today",
    tomorrow: "Tomorrow",
    events: (count: number) => (count === 1 ? "1 event" : `${count} events`),
  },
  from: "From",
  host: (name: string) => `by ${name}`,
  /** What a screen reader hears for an event card: title, category, time, place, host, badges, price. */
  cardLabel: (parts: {
    title: string;
    category: string;
    when: string;
    place: string | null;
    host: string | null;
    badges: string[];
    price: string | null;
  }) =>
    [
      `${parts.title}, ${parts.category}.`,
      `${parts.when}${parts.place ? ` at ${parts.place}` : ""}.`,
      parts.host ? `Hosted by ${parts.host}.` : null,
      parts.badges.length > 0 ? `${parts.badges.join(", ")}.` : null,
      parts.price ? `${parts.price}.` : null,
    ]
      .filter((part): part is string => part !== null)
      .join(" "),
  empty: {
    title: "Nothing here yet",
    body: "New events are added every day. Check back soon.",
    weekendBody: "Nothing listed for this weekend yet. See what's coming up instead.",
    narrowedBody: "Nothing matches these filters right now.",
    clear: "Clear filters",
    upcoming: "See upcoming",
  },
  more: { loading: "Loading more events", failed: "We couldn't load more events.", retry: "Try again" },
} as const;
