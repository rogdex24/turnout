import { type TicketPrice, ticketPrices } from "@turnout/contract/price";
import type { EventCard } from "./types.js";

export const readTickets = (json: string): TicketPrice[] => JSON.parse(json) as TicketPrice[]; // event.tickets, written by sync and putEvent

/** 0 is "Free", the rest rupees with Indian grouping. */
export const rupees = (price: number): string => (price === 0 ? "Free" : `₹${price.toLocaleString("en-IN")}`);

/** The price in a few words, or null when the source gave none. An amount that is only some people's price is never printed alone. */
export function priceWords(row: Pick<EventCard, "isFree" | "priceMin" | "tickets">): string | null {
  const prices = ticketPrices(readTickets(row.tickets));
  if (prices?.words) return prices.words;
  if (row.isFree) return "Free";
  if (row.priceMin === null) return null;
  return prices?.kind === "range" ? `From ${rupees(row.priceMin)}` : rupees(row.priceMin);
}
