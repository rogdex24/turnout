import type { Database } from "bun:sqlite";
import { CURRENT_EDITIONS_MAX, EDITION_MAX_ITEMS } from "@turnout/contract/editions";
import { type EditionRow, editionPicks, editionsNotOver, publishedEdition } from "../catalog/edition.js";
import { istCalendarDate } from "../utils/time.js";
import { ALL_DAYS, emptyFilters, queryListingEvents } from "./queries.js";
import type { EventCard, NowFn } from "./types.js";

export interface PublicEdition {
  edition: EditionRow;
  /** How many were picked. */
  picked: number;
  /** The ones that are listed, inside the edition's days and not started, in the order they were picked. */
  items: { line: string; event: EventCard }[];
  over: boolean;
}

function withItems(db: Database, edition: EditionRow, now: NowFn): PublicEdition {
  const picks = editionPicks(db, edition.id);
  const filters = emptyFilters();
  filters.eventIds = picks.map((pick) => pick.eventId);
  // Left alone when it is gone by: a first day of today would bring back what started this morning.
  if (edition.firstDay > istCalendarDate(now())) filters.from = edition.firstDay;
  filters.to = edition.lastDay;
  const events = new Map(queryListingEvents(db, filters, now, EDITION_MAX_ITEMS.collection, ALL_DAYS).map((row) => [row.id, row]));
  const items = picks.flatMap(({ eventId, line }) => {
    const event = events.get(eventId);
    return event ? [{ line, event }] : [];
  });
  return { edition, picked: picks.length, items, over: items.length === 0 || edition.lastDay < istCalendarDate(now()) };
}

/** What is on now: weekly first and the soonest of them, then the newest collection, and only those with something left to go to. */
export function currentEditions(db: Database, now: NowFn): PublicEdition[] {
  return editionsNotOver(db, istCalendarDate(now()))
    .map((edition) => withItems(db, edition, now))
    .filter((edition) => !edition.over)
    .slice(0, CURRENT_EDITIONS_MAX);
}

/** A published edition by its address, over or not. */
export function loadEdition(db: Database, slug: string, now: NowFn): PublicEdition | null {
  const edition = publishedEdition(db, slug);
  return edition && withItems(db, edition, now);
}
