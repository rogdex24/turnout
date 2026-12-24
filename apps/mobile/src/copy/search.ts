/** The search screen, and the button on Home that opens it. */
export const search = {
  open: "Search events, hosts or areas",
  label: "Search",
  placeholder: "Events, hosts or areas",
  clear: "Clear search",
  help: "Try a name, a host, an area or a day, like yoga tomorrow.",
  best: (shown: number, total: number) => `Best ${shown} of ${total} events`,
  closest: "No exact match. Closest:",
  empty: {
    title: "Nothing found",
    body: "We've noted your search, so we know what to look for. Try fewer words, or other ones.",
  },
} as const;
