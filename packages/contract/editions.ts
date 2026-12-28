import { z } from "zod";
import { eventSchema } from "./events.js";

/** An edition: a few events a person chose, each with a line. `weekly` is the weekend's; `collection` is a festival or another theme. */
export const EDITION_KINDS = ["weekly", "collection"] as const;
export const editionKindSchema = z.enum(EDITION_KINDS);
export type EditionKind = z.infer<typeof editionKindSchema>;

export const EDITION_MAX_ITEMS: Record<EditionKind, number> = { weekly: 5, collection: 12 };
/** Fewer than this is no edition: it cannot be published. */
export const EDITION_MIN_ITEMS = 3;
export const EDITION_LINE_MAX = 160;
export const EDITION_TITLE_MAX = 60;
export const EDITION_INTRO_MAX = 280;
/** The most editions `/api/editions/current` answers with. */
export const CURRENT_EDITIONS_MAX = 3;

const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);

export const editionItemSchema = z.object({
  /** Why it suits someone coming alone, from what the listing says. */
  line: z.string(),
  event: eventSchema,
});
export type EditionItem = z.infer<typeof editionItemSchema>;

export const editionSchema = z.object({
  slug: z.string(),
  /** The public page, for sharing. */
  url: z.string(),
  kind: editionKindSchema,
  /** Null for a weekly edition: its title is counted (`editionTitle`). */
  title: z.string().nullable(),
  intro: z.string().nullable(),
  /** IST days, both included. */
  first_day: day,
  last_day: day,
  /** How many were picked. `items` has the ones that are listed and have not started. */
  picked: z.number().int(),
  items: z.array(editionItemSchema),
});
export type Edition = z.infer<typeof editionSchema>;

/** GET /api/editions/current. An empty list when there is none. */
export const currentEditionsSchema = z.object({ editions: z.array(editionSchema) });

const NUMBERS = ["", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve"];

/** Friday to Sunday, or a part of it. */
function isWeekend(first: string, last: string): boolean {
  const weekday = (date: string) => new Date(`${date}T00:00:00Z`).getUTCDay();
  const days = (Date.parse(last) - Date.parse(first)) / 86_400_000;
  return days <= 2 && [5, 6, 0].includes(weekday(first)) && [5, 6, 0].includes(weekday(last));
}

/** "Five for the weekend". The number is what is shown now, so it is never more than the page has. */
export function editionTitle(edition: Pick<Edition, "title" | "first_day" | "last_day">, shown: number): string {
  if (edition.title !== null) return edition.title;
  return `${NUMBERS[shown] || "Picks"} for the ${isWeekend(edition.first_day, edition.last_day) ? "weekend" : "week"}`;
}
