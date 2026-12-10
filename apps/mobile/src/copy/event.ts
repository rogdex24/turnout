/** Every user-facing string lives under src/copy. The show page. */
export const event = {
  back: "Back",
  buy: (source: string) => `Buy on ${source}`,
  buyFallback: "Buy tickets",
  buyLabel: (source: string) => `Buy on ${source}, opens in your browser`,
  buyLabelFallback: "Buy tickets, opens in your browser",
  from: "From",
  ticketLabel: "Ticket",
  creditPrefix: "Listing from",
  credit: (source: string) => `Listing from ${source}`,
  creditLabel: (source: string) => `Listing from ${source}, opens in your browser`,
  loading: "Loading the show",
  notFound: {
    title: "This show isn't here any more",
    body: "It may have been taken down or the link may be wrong. See what's on instead.",
    action: "See all shows",
  },
  openFailed: "We couldn't open that link.",
} as const;
