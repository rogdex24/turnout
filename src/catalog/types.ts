import type { TicketPrice } from "@turnout/contract/price";
import type { Category } from "./category.js";

interface OccurrenceFields {
  sourceEventId: string;
  sourceSlotId: string;
  slug: string | null;
  title: string;
  description: string | null;
  startsAt: string; // UTC instant for timed rows; IST-midnight date anchor otherwise
  venueName: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  categories: string[];
  tags: string[];
  /** The kind a source's noisy labels point at, for an event whose title and venue say nothing. Never read for tags. */
  fallbackKind?: Category | null;
  priceMin: number | null;
  isFree: boolean;
  /** Each ticket the source lists, in its order. Null when this run could not read them, so what is stored stays. */
  tickets?: TicketPrice[] | null;
  sourceUrl: string;
  /** Absolute https cover URL, when the source sends one. */
  imageUrl?: string | null;
  organiser?: string | null;
}

export type Occurrence = OccurrenceFields & ({ timeKind: "timed"; endsAt: string | null } | { timeKind: "date-only"; endsAt: null });

export interface ListingRow {
  id: string;
  source: string;
  sourceEventId: string;
  title: string;
  venueName: string | null;
  timeKind: "timed" | "date-only";
  startsAt: string;
  firstSeenAt: string;
}
