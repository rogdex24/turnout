import type { Database } from "bun:sqlite";
import { AREA_ALIASES, type Area } from "../catalog/area.js";
import { TAGS, tagId } from "../catalog/tagVocabulary.js";
import { addDaysToDate, DAY_MS, endOfDayIst, istCalendarDate, startOfDayIst, tonightBoundsIst, weekendRangeIst } from "../utils/time.js";
import { ALL_DAYS, collapseRuns, queryListingEvents } from "./queries.js";
import type { EventCard, ListingFilters, NowFn } from "./types.js";

/** A search is one page, so this is the most it answers. */
export const SEARCH_LIMIT = 50;
const CLOSEST_LIMIT = 10;
const MAX_WORDS = 8;

/** Words people type around what they want, and the "s" that "new year's" leaves. */
const FILLER = new Set("event events show shows in at near the a an for to do things of and hyderabad hyd me s".split(" "));

type Window = { fromIso: string; toIso: string };
const days = (from: string, to = from): Window => ({ fromIso: startOfDayIst(from), toIso: endOfDayIst(to) });
const DATE_WORDS = new Map<string, (now: Date) => Window>([
  ["today", (now) => days(istCalendarDate(now))],
  ["tonight", tonightBoundsIst],
  ["tomorrow", (now) => days(addDaysToDate(istCalendarDate(now), 1))],
  [
    "weekend",
    (now) => {
      const { from, to } = weekendRangeIst(now);
      return days(from, to);
    },
  ],
]);

/** What an area is called in a search. Ingest needs "hitech city" in full; someone searching stops at "hitech". */
const AREA_NAMES: ReadonlyArray<[RegExp, Area]> = [...AREA_ALIASES, [/\bhi[\s-]?tech\b/i, "hitec-city"]];
/** A letter nobody here types (a rune), for words only the index and the code below use. */
const HIDDEN = "\u16a0";
/** The word every event in an area is indexed under, so a name of the area ("kphb") finds the area and "golf" does not find Golf Edge's. */
const areaKey = (area: string): string => `${HIDDEN}${area.replace(/-/g, "")}`;

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{M}\p{N}]+/gu) ?? [];
/** "stand up" and "board game" are also written as one word, so each pair of neighbours is indexed and searched as one too. */
const joinedPairs = (words: string[]): string[] => words.slice(1).map((word, i) => words[i] + word);

// Titles come in styled letters ("𝐏𝐎𝐓𝐓𝐄𝐑𝐘"); NFKC makes them plain ones, here and in the query.
const plain = (text: string | null): string => (text ?? "").normalize("NFKC");

// "Trade and jobs" names a group, so a saree sale does not answer a search for "jobs".
const TAG_LABELS = new Map(TAGS.filter(({ slug }) => slug !== "trade").map((tag) => [tagId(tag.facet, tag.slug), tag.label]));

// TEMP tables live in this connection, so the site's read-only handle can hold them.
const INDEX_SQL = `
CREATE VIRTUAL TABLE IF NOT EXISTS temp.search_words USING fts5(
  id UNINDEXED, title, joined, host, venue, place, kind, about, tokenize = 'porter unicode61 remove_diacritics 2');
DELETE FROM temp.search_words;`;
/** How well a row matches, by the columns above in order: the title most, the description least. Lower is better. */
const RANK = "bm25(search_words, 0, 10, 4, 6, 4, 3, 2, 0.2)";

type IndexedRow = Record<"id" | "title" | "area" | "category", string> &
  Record<"venue" | "description" | "host" | "tagIds", string | null> & { isFree: number };

/** What the index keeps beside its rows: its words less the descriptions', for `rankSpelling`, and every word in "-ing", for `halfTyped`. */
interface Vocabulary {
  words: Set<string>;
  ing: Set<string>;
}

function buildIndex(db: Database, rows: IndexedRow[]): Vocabulary {
  const texts = rows.map((row) => {
    const title = plain(row.title);
    const area = row.area === "other" ? "" : row.area;
    const kind = [
      row.category === "other" ? "" : row.category,
      row.isFree ? "free" : "",
      ...(row.tagIds?.split(",").map((id) => TAG_LABELS.get(id)) ?? []),
    ];
    return {
      id: row.id,
      title,
      joined: joinedPairs(wordsOf(title)).join(" "),
      host: plain(row.host),
      venue: plain(row.venue),
      place: area.replace(/-/g, " "),
      key: area && areaKey(area),
      kind: kind.join(" "),
      about: plain(row.description),
    };
  });
  // bm25 marks a long row down. With every row filled up to the same length, an event loses nothing by having a description, and
  // events that match in the same places tie, so they stay in time order.
  const all = texts.map(({ id, ...columns }) => wordsOf(Object.values(columns).join(" ")));
  const longest = Math.max(0, ...all.map((words) => words.length));
  db.transaction(() => {
    db.exec(INDEX_SQL);
    const words = db.prepare("INSERT INTO temp.search_words VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
    texts.forEach(({ id, title, joined, host, venue, place, key, kind, about }, i) => {
      const fill = ` ${HIDDEN}`.repeat(longest - all[i]!.length); // one entry per text
      words.run(id, title, joined, host, venue, `${place} ${key}`, kind, about + fill);
    });
  })();
  return {
    words: new Set(texts.flatMap(({ title, host, venue, place, kind }) => wordsOf([title, host, venue, place, kind].join(" ")))),
    ing: new Set(all.flat().filter((word) => word.endsWith("ing"))),
  };
}

/** Per handle: the last write its index has seen, a hash of the rows it was built from, and its words. */
const built = new WeakMap<Database, { seen: string; content: string; vocabulary: Vocabulary }>();

/**
 * Brings the index up to date when anything was written since the last search: `data_version` moves for other connections,
 * `total_changes` for this one, `schema_version` for a changed view. Most writes are not to events (the app counts views all the
 * time), so the rows are read and compared before the index is rebuilt. It starts at today, so a new day changes them too.
 * shortcut: a rebuild takes 30 ms for 500 events and 220 ms for 4,800, keep the index in the file and update it at ingest from about 2,000.
 */
function refreshIndex(db: Database, today: string): Vocabulary {
  const source = () =>
    JSON.stringify(db.query("SELECT data_version, schema_version FROM pragma_data_version, main.pragma_schema_version").get());
  const writes = () => (db.query("SELECT total_changes() AS n").get() as { n: number }).n;
  // Read before the rows, so a write that lands in between is seen as new next time.
  const from = `${today} ${source()}`;
  const last = built.get(db);
  if (last?.seen === `${from} ${writes()}`) return last.vocabulary;
  const rows = db
    .query(
      `SELECT id, title, venue_name AS venue, area, category, is_free AS isFree, description,
              (SELECT o.name FROM organiser o WHERE o.id = listable_event.organiser_id) AS host,
              (SELECT group_concat(t.tag_id) FROM event_tag t WHERE t.event_id = listable_event.id) AS tagIds
       FROM listable_event WHERE starts_at >= ?`,
    )
    .all(startOfDayIst(today)) as IndexedRow[];
  const content = String(Bun.hash(JSON.stringify(rows)));
  const vocabulary = last?.content === content ? last.vocabulary : buildIndex(db, rows);
  built.set(db, { seen: `${from} ${writes()}`, content, vocabulary });
  return vocabulary;
}

/** One thing an event must match: the words as typed, and the FTS5 expression for them. Every word is quoted, so none can be syntax. */
interface Term {
  text: string;
  match: string;
}

/**
 * A word that may go on. The index holds stems, so "gami" is not the start of what "gaming" is stored as ("game"): a word that
 * is on its way to one in "-ing" ("gami", "gamin", "runn") also matches as the finished one. Only when an event has that word:
 * "justing" is none, and its stem would find every "just" for someone who typed "justin".
 */
function halfTyped(word: string, ing: Set<string>): string {
  const finished = `${word.replace(/in?$/, "")}ing`;
  return ing.has(finished) ? `"${word}"* OR "${finished}"` : `"${word}"*`;
}

/** What was typed, as the terms to match and the dates they name. */
function readQuery(q: string, now: Date, ing: Set<string>): { terms: Term[]; windows: Window[] } {
  let text = plain(q)
    .toLowerCase()
    .replace(/\bthis\s+weekend\b/g, "weekend");
  const terms: Term[] = [];
  for (const [pattern, area] of AREA_NAMES) {
    const name = pattern.exec(text)?.[0];
    if (name === undefined) continue;
    terms.push({ text: name, match: `("${areaKey(area)}" OR "${name}")` });
    text = text.replace(name, " ");
  }
  const typed = wordsOf(text);
  const words = typed.filter((word) => !FILLER.has(word) && !DATE_WORDS.has(word)).slice(0, MAX_WORDS);
  const pairs = joinedPairs(words);
  // The last word may be half typed.
  const quoted = (list: string[]) => list.map((word, i) => (i === list.length - 1 ? halfTyped(word, ing) : `"${word}"`));
  const [alone, joined] = [quoted(words), quoted(pairs)];
  words.forEach((word, i) => {
    // By itself, or written as one word with the one before or after it.
    terms.push({ text: word, match: `(${[alone[i], joined[i - 1], joined[i]].filter(Boolean).join(" OR ")})` });
  });
  return { terms, windows: typed.flatMap((word) => DATE_WORDS.get(word)?.(now) ?? []) };
}

/** An event's id and how well it matches; lower is better, as bm25 counts. */
type Ranks = Map<string, number>;

function rankWords(db: Database, match: string): Ranks {
  const rows = db.query(`SELECT id, ${RANK} AS rank FROM temp.search_words WHERE search_words MATCH ?`).all(match) as Array<{
    id: string;
    rank: number;
  }>;
  // Rounded, so a hair's difference is a tie. To digits, not decimals: a word most events have is weighed in millionths.
  return new Map(rows.map((row) => [row.id, Number(row.rank.toPrecision(3))]));
}

/** How many letters to add, drop or change to turn one word into the other. */
function editDistance(a: string, b: string): number {
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i += 1) {
    const next = [i];
    // Both rows have b.length + 1 entries, filled left to right.
    for (let j = 1; j <= b.length; j += 1)
      next.push(Math.min(next[j - 1]! + 1, row[j]! + 1, row[j - 1]! + (a[i - 1] === b[j - 1] ? 0 : 1)));
    row = next;
  }
  return row[b.length]!;
}

/** Events with a word spelled almost like this one. */
function rankSpelling(db: Database, word: string, words: Set<string>): Ranks {
  // In a word of four letters one wrong letter is another word: "trek" is not "tree".
  const allowed = word.length < 5 ? 0 : word.length < 7 ? 1 : 2;
  const near = [...words].filter((other) => Math.abs(other.length - word.length) <= allowed && editDistance(word, other) <= allowed);
  return near.length === 0 ? new Map() : rankWords(db, near.map((other) => `"${other}"`).join(" OR "));
}

/** Near misses: each term finds events by itself, or by its spelling when nothing has it, and the events most terms found come first. */
function rankClosest(db: Database, terms: Term[], words: Set<string>): Ranks {
  const total: Ranks = new Map();
  for (const term of terms) {
    const found = rankWords(db, term.match);
    // bm25 stays far below 1000, so one more term always outweighs it.
    for (const [id, rank] of found.size > 0 ? found : rankSpelling(db, term.text, words)) total.set(id, (total.get(id) ?? 0) + rank - 1000);
  }
  return total;
}

/**
 * GET /api/events?q=: upcoming listed events, best match first, a run once with its earliest date. The other filters still apply.
 * `closest` means nothing matched every word and these are near misses, or none. `total` is how many matched, before the cut at
 * `limit`; near misses are no matches, so there it is how many are shown.
 */
export function searchEvents(
  db: Database,
  q: string,
  filters: ListingFilters,
  now: NowFn,
  limit: number,
): { rows: EventCard[]; total: number; match: "exact" | "closest" } {
  const at = now();
  const { words, ing } = refreshIndex(db, istCalendarDate(at));
  const { terms, windows: named } = readQuery(q, at, ing);
  const windows: Window[] = [{ fromIso: at.toISOString(), toIso: new Date(at.getTime() + ALL_DAYS * DAY_MS).toISOString() }, ...named];
  if (filters.from) windows.push({ fromIso: startOfDayIst(filters.from), toIso: windows[0]!.toIso });
  if (filters.to) windows.push({ fromIso: windows[0]!.fromIso, toIso: endOfDayIst(filters.to) });
  const fromIso = windows
    .map((window) => window.fromIso)
    .sort()
    .at(-1)!; // the first window is always there
  const toIso = windows.map((window) => window.toIso).sort()[0]!;

  const find = (ranks: Ranks | null): EventCard[] => {
    if (ranks?.size === 0) return [];
    const within = {
      ...filters,
      // The whole first day, for events with a date and no time. Timed ones are cut to the hour below.
      from: istCalendarDate(new Date(fromIso)),
      to: null,
      toIso,
      sortByTime: true,
      eventIds: ranks ? [...ranks.keys()] : undefined,
      // A point without a radius only orders a list, and here the match does.
      ...(filters.radiusKm === null ? { lat: null, lng: null } : {}),
    };
    const rows = queryListingEvents(db, within, now, Number.MAX_SAFE_INTEGER, ALL_DAYS).filter(
      (row) => row.timeKind === "date-only" || row.startsAt >= fromIso,
    );
    const events = collapseRuns(rows, at).map(({ row }) => row);
    // Sorting keeps the time order of events that match equally well.
    if (ranks) events.sort((a, b) => ranks.get(a.id)! - ranks.get(b.id)!); // every row came from `ranks`
    return events;
  };

  const exact = find(terms.length === 0 ? null : rankWords(db, terms.map((term) => term.match).join(" AND ")));
  if (terms.length === 0 || exact.length > 0) return { rows: exact.slice(0, limit), total: exact.length, match: "exact" };
  const closest = find(rankClosest(db, terms, words)).slice(0, Math.min(limit, CLOSEST_LIMIT));
  return { rows: closest, total: closest.length, match: "closest" };
}
