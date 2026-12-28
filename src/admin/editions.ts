/** The Picks page: editions and their events. The rows are catalog's (`catalog/edition.ts`), and every write leaves an `operator_action` row. */
import type { Database } from "bun:sqlite";
import {
  EDITION_INTRO_MAX,
  EDITION_KINDS,
  EDITION_LINE_MAX,
  EDITION_MAX_ITEMS,
  EDITION_MIN_ITEMS,
  EDITION_TITLE_MAX,
} from "@turnout/contract/editions";
import { z } from "zod";
import {
  allEditions,
  createEdition,
  deleteEdition,
  type EditionRow,
  editionById,
  editionPicks,
  saveEdition,
  setEditionState,
} from "../catalog/edition.js";
import { mergedInto } from "../catalog/listability.js";
import { recordAction } from "../social/operator.js";
import { addDaysToDate, endOfDayIst, istCalendarDate, startOfDayIst } from "../utils/time.js";
import { bad, HttpError, parseBody } from "./api.js";
import { hiddenReasons, IS_LISTED_SQL } from "./reasons.js";

const LONGEST_WEEK_DAYS = 7;

interface PickedEvent {
  id: string;
  title: string;
  startsAt: string;
  venueName: string | null;
  timeKind: string;
  listed: number;
}

const pickedEvent = (db: Database, eventId: string): PickedEvent | null =>
  db
    .query(
      `SELECT event.id, event.title, event.starts_at AS startsAt, event.venue_name AS venueName, event.time_kind AS timeKind,
              ${IS_LISTED_SQL} AS listed
       FROM event_summary AS event WHERE event.id = ?`,
    )
    .get(eventId) as PickedEvent | null;

type Days = Pick<EditionRow, "firstDay" | "lastDay">;

const inDates = (event: PickedEvent | null, { firstDay, lastDay }: Days) =>
  event !== null && event.startsAt >= startOfDayIst(firstDay) && event.startsAt <= endOfDayIst(lastDay);

/** Why the public does not see an event in an edition, or null when it does. The same rule as `web/editions.ts` (`test/editions.test.ts`). */
function leftOut(db: Database, event: PickedEvent, days: Days, now: Date) {
  if (event.listed !== 1) return `not listed: ${hiddenReasons(db, event.id).join(", ")}`;
  if (!inDates(event, days)) return "outside the dates";
  const from = event.timeKind === "date-only" ? startOfDayIst(istCalendarDate(now)) : now.toISOString();
  return event.startsAt < from ? "started" : null;
}

const itemsOf = (db: Database, edition: EditionRow, now: Date) =>
  editionPicks(db, edition.id).flatMap(({ eventId, line }) => {
    const event = pickedEvent(db, eventId);
    if (event === null) return []; // an event row is never deleted while an item points at it
    const { title, startsAt, venueName } = event;
    return [{ eventId, line, title, startsAt, venueName, leftOut: leftOut(db, event, edition, now) }];
  });

export const listEditions = (db: Database, now: Date) => ({
  editions: allEditions(db).map((edition) => ({
    ...edition,
    over: edition.lastDay < istCalendarDate(now),
    items: itemsOf(db, edition, now),
  })),
});

const day = z.string().refine((value) => /^\d{4}-\d{2}-\d{2}$/.test(value) && addDaysToDate(value, 0) === value, "a day is YYYY-MM-DD");
const title = z
  .string()
  .trim()
  .max(EDITION_TITLE_MAX)
  .transform((value) => value || null);

const createBody = z.strictObject({ kind: z.enum(EDITION_KINDS), title, firstDay: day, lastDay: day });
const saveBody = z.strictObject({
  title,
  intro: z
    .string()
    .trim()
    .max(EDITION_INTRO_MAX)
    .transform((value) => value || null),
  firstDay: day,
  lastDay: day,
  items: z
    .array(z.strictObject({ eventId: z.string().min(1).max(100), line: z.string().trim().min(1).max(EDITION_LINE_MAX) }))
    .max(EDITION_MAX_ITEMS.collection),
});

function checkFacts(kind: EditionRow["kind"], facts: { title: string | null; firstDay: string; lastDay: string }): void {
  if (facts.lastDay < facts.firstDay) throw bad("the last day is before the first");
  if (kind === "collection" && facts.title === null) throw bad("a collection needs a title");
  if (kind === "weekly" && facts.title !== null) throw bad("a weekly edition has no title of its own: it is counted");
  if (kind === "weekly" && facts.lastDay > addDaysToDate(facts.firstDay, LONGEST_WEEK_DAYS - 1)) {
    throw bad(`a weekly edition is at most ${LONGEST_WEEK_DAYS} days long`);
  }
}

function needEdition(db: Database, id: string): EditionRow {
  const edition = editionById(db, id);
  if (edition === null) throw new HttpError(404, "no such edition");
  return edition;
}

const trail = (db: Database, action: string, subjectId: string, now: Date, detail?: Record<string, string | number | null>) =>
  recordAction(db, { action, subjectKind: "edition", subjectId, detail, now });

export function createEditionAction(db: Database, body: unknown, now: Date) {
  const fields = parseBody(createBody, body);
  checkFacts(fields.kind, fields);
  return db
    .transaction(() => {
      const id = createEdition(db, fields, now.toISOString());
      if (id === null) throw bad("that title gives no address: use some Latin letters or digits");
      trail(db, "edition_create", id, now);
      return { id };
    })
    .immediate();
}

/** Saves the whole edition. An event that is new in it must be one the public can see; one that was there stays, so a line can still be corrected. */
export function saveEditionAction(db: Database, id: string, body: unknown, now: Date) {
  const sent = parseBody(saveBody, body);
  // A page that was open while two events were merged still sends the old id.
  const content = { ...sent, items: sent.items.map((item) => ({ ...item, eventId: mergedInto(db, item.eventId) ?? item.eventId })) };
  return db
    .transaction(() => {
      const edition = needEdition(db, id);
      checkFacts(edition.kind, content);
      const most = EDITION_MAX_ITEMS[edition.kind];
      if (content.items.length > most) throw bad(`at most ${most} events`);
      if (new Set(content.items.map((item) => item.eventId)).size < content.items.length) throw bad("an event is in it twice");
      if (edition.state === "published" && content.items.length < EDITION_MIN_ITEMS) {
        throw new HttpError(409, `a published edition keeps at least ${EDITION_MIN_ITEMS} events; unpublish it first`);
      }
      const before = new Set(editionPicks(db, id).map((pick) => pick.eventId));
      for (const { eventId } of content.items) {
        if (before.has(eventId)) continue;
        const event = pickedEvent(db, eventId);
        if (event === null) throw new HttpError(404, "no such event");
        const why = leftOut(db, event, content, now);
        if (why !== null) throw new HttpError(409, `${event.title}: ${why}`);
      }
      const moved = content.firstDay !== edition.firstDay || content.lastDay !== edition.lastDay;
      if (edition.state === "published" && moved && !content.items.some(({ eventId }) => inDates(pickedEvent(db, eventId), content))) {
        throw new HttpError(409, "none of its events is inside those dates; unpublish it first");
      }
      saveEdition(db, id, content, now.toISOString());
      trail(db, "edition_save", id, now, { items: content.items.length });
      return { id };
    })
    .immediate();
}

export function publishEditionAction(db: Database, id: string, now: Date) {
  return db
    .transaction(() => {
      const edition = needEdition(db, id);
      if (edition.state === "published") return { id };
      const shown = itemsOf(db, edition, now).filter((item) => item.leftOut === null).length;
      if (shown < EDITION_MIN_ITEMS) {
        throw new HttpError(409, `${shown} of its events are listed and still to come; it needs at least ${EDITION_MIN_ITEMS}`);
      }
      setEditionState(db, id, "published", now.toISOString());
      trail(db, "edition_publish", id, now, { shown });
      return { id };
    })
    .immediate();
}

export function unpublishEditionAction(db: Database, id: string, now: Date) {
  return db
    .transaction(() => {
      if (needEdition(db, id).state === "draft") return { id };
      setEditionState(db, id, "draft", now.toISOString());
      trail(db, "edition_unpublish", id, now);
      return { id };
    })
    .immediate();
}

export function deleteEditionAction(db: Database, id: string, now: Date): void {
  db.transaction(() => {
    if (needEdition(db, id).state !== "draft") throw new HttpError(409, "unpublish it first: people may have its link");
    deleteEdition(db, id);
    trail(db, "edition_delete", id, now);
  }).immediate();
}
