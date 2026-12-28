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
