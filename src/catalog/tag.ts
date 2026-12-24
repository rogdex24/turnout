import type { Database } from "bun:sqlite";
import { deriveTags, TAG_FACETS, TAGS, tagId } from "./tagVocabulary.js";

const quoted = (values: readonly string[]) => values.map((value) => `'${value}'`).join(", ");

const SCHEMA_SQL = `
-- The tag vocabulary, seeded from tagVocabulary.ts on every migrate. The code is the source of truth; these rows exist to join on.
CREATE TABLE IF NOT EXISTS tag (
  id TEXT PRIMARY KEY,
  facet TEXT NOT NULL CHECK (facet IN (${quoted(TAG_FACETS)})),
  slug TEXT NOT NULL,
  label TEXT NOT NULL,
  UNIQUE (facet, slug)
) STRICT;

-- Which tags an event has. Decided at ingest from the primary listing, like category.
CREATE TABLE IF NOT EXISTS event_tag (
  event_id TEXT NOT NULL REFERENCES event(id) ON DELETE CASCADE,
  tag_id TEXT NOT NULL REFERENCES tag(id) ON DELETE CASCADE,
  PRIMARY KEY (event_id, tag_id)
) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS idx_event_tag_tag ON event_tag(tag_id, event_id);
`;

/** Creates the tables and makes the `tag` rows match the vocabulary: new tags added, labels updated, removed tags dropped. */
export function migrate(db: Database): void {
  db.exec(SCHEMA_SQL);
  const upsert = db.prepare(
    "INSERT INTO tag (id, facet, slug, label) VALUES (?, ?, ?, ?) ON CONFLICT(id) DO UPDATE SET label = excluded.label WHERE label != excluded.label",
  );
  for (const tag of TAGS) upsert.run(tagId(tag.facet, tag.slug), tag.facet, tag.slug, tag.label);
  const ids = TAGS.map((tag) => tagId(tag.facet, tag.slug));
  db.prepare(`DELETE FROM tag WHERE id NOT IN (${ids.map(() => "?").join(", ")})`).run(...ids);
}

/** Replaces an event's tags with the ones its source labels and title support. Returns the writer so a loop prepares once. */
export function eventTagWriter(db: Database): (eventId: string, labels: string[], title: string, tags: string[]) => void {
  const clear = db.prepare("DELETE FROM event_tag WHERE event_id = ?");
  const insert = db.prepare("INSERT INTO event_tag (event_id, tag_id) VALUES (?, ?)");
  return (eventId, labels, title, tags) => {
    clear.run(eventId);
    for (const tag of deriveTags(labels, title, tags)) insert.run(eventId, tagId(tag.facet, tag.slug));
  };
}
