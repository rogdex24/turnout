import { type TicketPrice, ticketPrices } from "@turnout/contract/price";

/**
 * The price an event is filtered and shown by: worked out from its tickets when the source lists them, else the source's own
 * claim. Decided once at ingest, like category and area, so the public API, the site and the phone read one number.
 */
export function eventPrice(
  tickets: readonly TicketPrice[],
  claim: { priceMin: number | null; isFree: boolean },
): { priceMin: number | null; isFree: boolean } {
  const prices = ticketPrices(tickets);
  return prices ? { priceMin: prices.forOne, isFree: prices.isFree } : claim;
}

export const readTickets = (json: string): TicketPrice[] => JSON.parse(json) as TicketPrice[]; // event.tickets, written by sync and putEvent

/** 0 is "Free", the rest rupees with Indian grouping. */
export const rupees = (price: number): string => (price === 0 ? "Free" : `₹${price.toLocaleString("en-IN")}`);

/** The price in a few words, or null when the source gave none. An amount that is only some people's price is never printed alone. */
export function priceWords(row: { isFree: number; priceMin: number | null; tickets: string }): string | null {
  const prices = ticketPrices(readTickets(row.tickets));
  if (prices?.words) return prices.words;
  if (row.isFree) return "Free";
  if (row.priceMin === null) return null;
  return prices?.kind === "range" ? `From ${rupees(row.priceMin)}` : rupees(row.priceMin);
}
