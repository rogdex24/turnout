import type { Database } from "bun:sqlite";
import {
  EDITION_INTRO_MAX,
  EDITION_KINDS,
  EDITION_LINE_MAX,
  EDITION_MAX_ITEMS,
  EDITION_TITLE_MAX,
  type EditionKind,
} from "@turnout/contract/editions";
import { ulid } from "../utils/ulid.js";
import { mergedInto } from "./listability.js";
import { organiserSlug } from "./organiser.js";

const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");
const DAY = "[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]";

const SCHEMA_SQL = `
-- A few events a person chose, each with a line: the weekend's picks, or a festival. A weekly one has no title, because its
-- title counts what is still to come (editionTitle in the contract). 'current' is a route of the API.
CREATE TABLE IF NOT EXISTS edition (
  id TEXT PRIMARY KEY,
  slug TEXT NOT NULL UNIQUE CHECK (slug != '' AND slug != 'current' AND slug NOT GLOB '*[^a-z0-9-]*'),
  kind TEXT NOT NULL CHECK (kind IN (${quoted(EDITION_KINDS)})),
  title TEXT CHECK (length(title) BETWEEN 1 AND ${EDITION_TITLE_MAX}),
  intro TEXT CHECK (length(intro) BETWEEN 1 AND ${EDITION_INTRO_MAX}),
  -- IST days, both included.
  first_day TEXT NOT NULL CHECK (first_day GLOB '${DAY}'),
  last_day TEXT NOT NULL CHECK (last_day GLOB '${DAY}'),
  state TEXT NOT NULL DEFAULT 'draft' CHECK (state IN ('draft', 'published')),
  published_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  CHECK (last_day >= first_day),
  CHECK ((kind = 'weekly') = (title IS NULL)),
  CHECK ((state = 'published') = (published_at IS NOT NULL))
) STRICT;
CREATE INDEX IF NOT EXISTS idx_edition_published ON edition(last_day) WHERE state = 'published';

CREATE TABLE IF NOT EXISTS edition_item (
  edition_id TEXT NOT NULL REFERENCES edition(id) ON DELETE CASCADE,
  event_id TEXT NOT NULL REFERENCES event(id),
  position INTEGER NOT NULL CHECK (position BETWEEN 1 AND ${EDITION_MAX_ITEMS.collection}),
  -- Why it suits someone coming alone, from what the listing says. It describes the event and claims no visit.
  line TEXT NOT NULL CHECK (length(trim(line)) > 0 AND length(line) <= ${EDITION_LINE_MAX}),
  PRIMARY KEY (edition_id, event_id),
  UNIQUE (edition_id, position)
) STRICT;
`;

/** Runs after the catalog migrate: an item points at an event. */
export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
}

export interface EditionRow {
  id: string;
  slug: string;
  kind: EditionKind;
  title: string | null;
  intro: string | null;
  firstDay: string;
  lastDay: string;
  state: "draft" | "published";
  publishedAt: string | null;
}

export interface EditionPick {
  eventId: string;
  line: string;
}

const SELECT = `SELECT id, slug, kind, title, intro, first_day AS firstDay, last_day AS lastDay, state, published_at AS publishedAt FROM edition`;

/** Every edition, newest dates first. For the operator: drafts are in it. */
export const allEditions = (db: Database): EditionRow[] =>
  db.query(`${SELECT} ORDER BY last_day DESC, created_at DESC, id DESC`).all() as EditionRow[];

export const editionById = (db: Database, id: string): EditionRow | null => db.query(`${SELECT} WHERE id = ?`).get(id) as EditionRow | null;

/** A published edition, over or not. */
export const publishedEdition = (db: Database, slug: string): EditionRow | null =>
  db.query(`${SELECT} WHERE slug = ? AND state = 'published'`).get(slug) as EditionRow | null;

/** The published editions whose last day is not over: weekly first and the soonest of them, because next week's may be out early, then the newest collection. */
export const editionsNotOver = (db: Database, today: string): EditionRow[] =>
  db
    .query(
      `${SELECT} WHERE state = 'published' AND last_day >= ?
       ORDER BY kind = 'weekly' DESC, CASE kind WHEN 'weekly' THEN first_day END, published_at DESC, id DESC`,
    )
    .all(today) as EditionRow[];

/** An event that dedupe merged into another is that other one here, with its own line and place, and drops out when the other was picked too. */
export function followMerges(db: Database, picks: EditionPick[]): EditionPick[] {
  const picked = new Set(picks.map((pick) => pick.eventId));
  return picks.flatMap((pick) => {
    const into = mergedInto(db, pick.eventId);
    if (into === null) return [pick];
    if (picked.has(into)) return [];
    picked.add(into);
    return [{ ...pick, eventId: into }];
  });
}

/** What was picked, in order, whether or not it is still listed, with merges followed. */
export const editionPicks = (db: Database, id: string): EditionPick[] =>
  followMerges(
    db,
    db.query("SELECT event_id AS eventId, line FROM edition_item WHERE edition_id = ? ORDER BY position").all(id) as EditionPick[],
  );

export interface NewEdition {
  /** Set by the seeds, which look their edition up again. Otherwise it comes from the first day or the title. */
  slug?: string;
  kind: EditionKind;
  title: string | null;
  firstDay: string;
  lastDay: string;
}

/** A new draft. Its address never changes, because people share it. Null when a title gives none. */
export function createEdition(db: Database, { slug: chosen, kind, title, firstDay, lastDay }: NewEdition, nowIso: string): string | null {
  const base = chosen ?? (kind === "weekly" ? `weekend-${firstDay}` : organiserSlug(title ?? ""));
  if (!base) return null;
  const taken = (slug: string) => slug === "current" || db.query("SELECT 1 FROM edition WHERE slug = ?").get(slug) !== null;
  let slug = base;
  for (let n = 2; taken(slug); n++) slug = `${base}-${n}`;
  const id = ulid(new Date(nowIso));
  db.query(
    "INSERT INTO edition (id, slug, kind, title, first_day, last_day, created_at, updated_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?7)",
  ).run(id, slug, kind, title, firstDay, lastDay, nowIso);
  return id;
}

export interface EditionContent {
  title: string | null;
  intro: string | null;
  firstDay: string;
  lastDay: string;
  /** In order. */
  items: readonly EditionPick[];
}

/** Replaces what an edition says and holds. The caller has checked the events and runs it in a transaction. */
export function saveEdition(db: Database, id: string, content: EditionContent, nowIso: string): void {
  db.query("UPDATE edition SET title = ?, intro = ?, first_day = ?, last_day = ?, updated_at = ? WHERE id = ?").run(
    content.title,
    content.intro,
    content.firstDay,
    content.lastDay,
    nowIso,
    id,
  );
  db.query("DELETE FROM edition_item WHERE edition_id = ?").run(id);
  const insert = db.query("INSERT INTO edition_item (edition_id, event_id, position, line) VALUES (?, ?, ?, ?)");
  for (const [index, { eventId, line }] of content.items.entries()) insert.run(id, eventId, index + 1, line);
}

/** Publishes an edition or takes it back to a draft. */
export function setEditionState(db: Database, id: string, state: EditionRow["state"], nowIso: string): void {
  db.query("UPDATE edition SET state = ?, published_at = ?, updated_at = ? WHERE id = ?").run(
    state,
    state === "published" ? nowIso : null,
    nowIso,
    id,
  );
}

export const deleteEdition = (db: Database, id: string): void => void db.query("DELETE FROM edition WHERE id = ?").run(id);
