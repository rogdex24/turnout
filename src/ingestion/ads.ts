/**
 * Searches Meta's Ad Library for Hyderabad events and hosts, through Treg. An ad with a day to come waits on the To review page like a
 * post (`takePost` in `instagram.ts`), and its advertiser goes on a list for a person to follow or to leave. Nothing here publishes.
 * Why, and the risks: docs/technical/decisions.md, 2026-12-30.
 */
import type { Database } from "bun:sqlite";
import { normalizeHandle } from "@turnout/contract/profile";
import { z } from "zod";
import { DAY_MS } from "../utils/time.js";
import { NOT_BOOKING, namesHyderabad } from "./caption.js";
import { accountName, addAccounts, type FoundPost, type Reader, takePost } from "./instagram.js";
import { adUrl, canonicalPostUrl, withAdLink } from "./posts.js";
import { callTreg, type Failure, failed, UNKNOWN_FORM } from "./treg.js";

/** Treg gives about 30 of these a day for nothing, so all of them fit in one day with room for a second try. */
export const SEARCHES = [
  "pottery workshop hyderabad",
  "art workshop hyderabad",
  "craft workshop hyderabad",
  "dance workshop hyderabad",
  "baking workshop hyderabad",
  "flea market hyderabad",
  "supper club hyderabad",
  "board games hyderabad",
  "run club hyderabad",
  "trek hyderabad",
  "singles mixer hyderabad",
  "live music hyderabad",
  "open mic hyderabad",
  "comedy show hyderabad",
  "stargazing hyderabad",
  "book club hyderabad",
  "meetup hyderabad",
  "exhibition hyderabad",
  "festival hyderabad",
  "kids fair hyderabad",
  "gachibowli workshop",
  "jubilee hills workshop",
  "banjara hills event",
  "kondapur event",
];
const SEARCH_AGAIN_DAYS = 6;
/** How much of an ad's words the list shows. */
const WORDS_SHOWN = 160;

// ---- what an ad says ----

const text = z.string().max(10_000).nullish().catch(null);
const cardSchema = z.object({ body: text, title: text, link_url: text });
const adSchema = z.object({
  ad_archive_id: z.string().regex(/^\d{1,30}$/),
  page_id: z.string().regex(/^\d{1,30}$/),
  // No longer than the host of an event can be.
  page_name: z.string().trim().min(1).max(120),
  /** Midnight in California, so only a day, and in India it can be the day after. */
  start_date: z.iso.datetime({ offset: true }),
  body: text,
  title: text,
  cards: z.array(cardSchema.catch({ body: null, title: null, link_url: null })).catch([]),
  link_url: text,
  page_url: text,
});
type Ad = z.infer<typeof adSchema>;
const answerSchema = z.object({ output: z.object({ ads: z.array(z.unknown()) }) });

/** Its body, title and cards, each said once. An ad made from a catalogue can still have its blanks, "{{product.name}}". */
function wordsIn(ad: Ad): string {
  let words = "";
  for (const part of [ad.body, ad.title, ...ad.cards.flatMap((card) => [card.body, card.title])]) {
    const said = part?.trim() ?? "";
    if (said !== "" && !said.includes("{{") && !words.includes(said)) words += (words && "\n") + said;
  }
  return words;
}

const linksIn = (ad: Ad) =>
  [ad.link_url, ...ad.cards.map((card) => card.link_url)].flatMap((link) => (link && URL.canParse(link) ? [new URL(link)] : []));

// Of an address only the site and the path: a token in the query can spell anything.
const isInHyderabad = (ad: Ad) =>
  namesHyderabad([ad.page_name, wordsIn(ad), ...linksIn(ad).map((link) => link.hostname + link.pathname)].join("\n"));

const NOISE = /token|session|clid$|^(?:_ga|_gl|ref|placement|hsa_.*|(?:ad|adset|campaign)_?(?:id|name)?|site_source_name)$/i;

/** Where the ad leads: its one page, else its one WhatsApp chat with an Indian mobile number. Two pages are for a person to choose from. */
function linkOf(ad: Ad): string | null {
  const pages = new Set<string>();
  const chats = new Set<string>();
  for (const link of linksIn(ad)) {
    const phone =
      link.hostname === "api.whatsapp.com" ? link.searchParams.get("phone") : link.hostname === "wa.me" ? link.pathname.slice(1) : "";
    if (/^91[6-9]\d{9}$/.test(phone ?? "")) chats.add(`https://wa.me/${phone}`);
    if (link.protocol !== "https:" || link.username || link.password || NOT_BOOKING.test(link.href)) continue;
    for (const [name, value] of [...link.searchParams]) if (NOISE.test(name) || value.includes("{{")) link.searchParams.delete(name);
    pages.add(canonicalPostUrl(link.href) ?? link.href);
  }
  const [link, second] = pages.size > 0 ? pages : chats;
  // 500 is the most the form takes.
  return link !== undefined && second === undefined && link.length <= 500 ? link : null;
}

// ---- the advertiser's Instagram name ----

const COMMON = new Set(["the", "hyderabad", "hyd", "india", "official"]);
/** What hosts put before and after their name to get one that is free. */
const LEAD = "(?:the|hyderabad|hyd)?[._]*";
const PLACE = "official|hyderabad|hyd|india|in";
const nameWords = (name: string) =>
  name
    .normalize("NFKC")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((word) => word !== "" && !COMMON.has(word));

/**
 * The Instagram name of the advertiser, or null. An ad can be run together with another account, and then its links and even the address of
 * the page are that account's. So a name counts only when it reads like the page's own: it starts with the whole name, or is made of its
 * first word and others of it. "Aura" is not in "restaurant" or "aurangabad": after a page's one word the word has to end. In the text,
 * where hosts tag guests, venues and ticket sellers, it has to be the page's name and nothing else.
 */
function instagramOf(ad: Ad): string | null {
  const words = nameWords(ad.page_name);
  const page = words.join("");
  if (page.length < 4) return null;
  const [first = "", ...others] = words.map((word) => word.replace(/s$/, "")).filter((word) => word.length >= 4);
  // The words are of a-z and 0-9 only, so they need no escape.
  const starts = new RegExp(`^${LEAD}${[...page].join("[._]*")}${words.length > 1 ? "" : `(?:${PLACE})?(?![a-z])`}`);
  const other = `(?:${others.join("|")})s?`;
  const madeOf = others.length === 0 ? null : new RegExp(`^${LEAD}${first}s?${other}(?:${other}|${PLACE})*$`);
  const holds = (name: string) => starts.test(name) || madeOf?.test(name.replace(/[._]/g, "")) === true;
  const is = (name: string) => name.replace(/[._]/g, "").replace(/^the|(?:hyderabad|hyd|india|official|in)$/g, "") === page;
  const linked = [ad.page_url, ad.link_url, ...ad.cards.map((card) => card.link_url)].flatMap((link) =>
    // "instagram.com/_u/name" opens the app.
    link && /^https?:\/\/(?:www\.)?instagram\.com\//i.test(link) ? [link.replace("/_u/", "/")] : [],
  );
  const written = [...wordsIn(ad).matchAll(/(?<![\w.@/])@([a-z0-9_.]*[a-z0-9_])|instagram\.com\/[\w.]*\w/gi)].map(
    (match) => match[1] ?? match[0],
  );
  const read = (names: string[]) => names.flatMap((name) => normalizeHandle("instagram", name) ?? []);
  return read(linked).find(holds) ?? read(written).find(is) ?? null;
}

// ---- the search ----

export type SearchResult =
  | {
      ok: true;
      ads: number;
      elsewhere: number;
      rejected: number;
      queued: number;
      known: number;
      repeats: number;
      skipped: number;
      unreadable: number;
      hosts: number;
    }
  | Failure;

/** One search: the ads with a day to come wait for a person, and each advertiser we do not follow goes on the list. */
export async function searchAds(reader: Reader, query: string): Promise<SearchResult> {
  const { db } = reader;
  const answer = await callTreg(reader, "treg.meta-ads.library.search:free", { q: query, country: "IN" });
  const now = reader.now();
  const fail = (failure: Failure) => {
    db.query(
      "INSERT INTO ad_search (query, last_failure) VALUES (?, ?) ON CONFLICT(query) DO UPDATE SET last_failure = excluded.last_failure",
    ).run(query, failure.failure);
    return failure;
  };
  if (!answer.ok) return fail(answer);
  const parsed = answerSchema.safeParse(answer.json);
  if (!parsed.success) return fail(failed(UNKNOWN_FORM));
  const rows = parsed.data.output.ads;
  const ads = rows.flatMap((row) => adSchema.safeParse(row).data ?? []);
  if (ads.length === 0 && rows.length > 0) return fail(failed(UNKNOWN_FORM));

  return db
    .transaction((): SearchResult => {
      const count = {
        ok: true as const,
        ads: rows.length,
        elsewhere: 0,
        rejected: 0,
        queued: 0,
        known: 0,
        repeats: 0,
        skipped: 0,
        unreadable: rows.length - ads.length,
        hosts: 0,
      };
      // The newest first, so of the same words in several ads the newest is kept.
      for (const ad of ads.sort((a, b) => b.start_date.localeCompare(a.start_date))) {
        if (!isInHyderabad(ad)) count.elsewhere += 1;
        else {
          const { isNew, outcome } = takeAd(db, ad, now);
          count[outcome] += 1;
          if (isNew) count.hosts += 1;
        }
      }
      db.query(
        `INSERT INTO ad_search (query, last_worked_at) VALUES (?, ?)
         ON CONFLICT(query) DO UPDATE SET last_worked_at = excluded.last_worked_at, last_failure = NULL`,
      ).run(query, now.toISOString());
      return count;
    })
    .immediate();
}

function takeAd(db: Database, ad: Ad, now: Date): { isNew: boolean; outcome: "rejected" | ReturnType<typeof takePost> } {
  const held = db.query("SELECT instagram, rejected_at AS rejectedAt FROM ad_host WHERE page_id = ?").get(ad.page_id) as {
    instagram: string | null;
    rejectedAt: string | null;
  } | null;
  const words = wordsIn(ad);
  // A name that a person typed, or that an earlier ad gave, stays.
  const instagram = held?.instagram ?? instagramOf(ad);
  const isRead = instagram !== null && db.query("SELECT 1 FROM instagram_account WHERE name = ?").get(instagram) !== null;
  // An advertiser can have several pages with one account, and a person's no is to all of them.
  const twins = db
    .query("SELECT count(*) AS n, max(rejected_at) AS rejectedAt FROM ad_host WHERE instagram = ? AND page_id <> ?")
    .get(instagram, ad.page_id) as { n: number; rejectedAt: string | null };
  const rejectedAt = held?.rejectedAt ?? twins.rejectedAt;
  // Also for an account we read: its next ad may not give the name, and the row is where we know it from.
  db.query(
    `INSERT INTO ad_host (page_id, name, instagram, ad_url, words, found_at, rejected_at) VALUES (?, ?, ?, ?, ?, ?, ?)
     ON CONFLICT(page_id) DO UPDATE SET instagram = excluded.instagram, rejected_at = excluded.rejected_at`,
  ).run(
    ad.page_id,
    ad.page_name,
    instagram,
    adUrl(ad.ad_archive_id),
    // By character, so an emoji is not cut in two.
    [...words.replace(/\s+/g, " ")].slice(0, WORDS_SHOWN).join(""),
    now.toISOString(),
    rejectedAt,
  );
  if (rejectedAt !== null) return { isNew: false, outcome: "rejected" };
  const post: FoundPost = {
    url: adUrl(ad.ad_archive_id),
    host: instagram ?? ad.page_name,
    caption: withAdLink(words, linkOf(ad)),
    postedAt: new Date(ad.start_date).toISOString(),
  };
  return { isNew: held === null && twins.n === 0 && !isRead, outcome: takePost(db, post, now) };
}

/** The searches that did not work in the last 6 days, so each runs about once a week. Not ok when it was stopped or none worked. */
export async function searchDueAds(reader: Reader, log: (line: string) => void): Promise<{ ok: boolean }> {
  const since = new Date(reader.now().getTime() - SEARCH_AGAIN_DAYS * DAY_MS).toISOString();
  const worked = reader.db.query("SELECT 1 FROM ad_search WHERE query = ? AND last_worked_at > ?");
  const due = SEARCHES.filter((query) => worked.get(query, since) === null);
  const sum = { searches: 0, ads: 0, queued: 0, hosts: 0 };
  let stopped = false;
  for (const query of due) {
    const result = await searchAds(reader, query);
    if (!result.ok) {
      log(`${query}: ${result.failure}`);
      stopped = result.stop;
      if (stopped) break;
      continue;
    }
    sum.searches += 1;
    for (const key of ["ads", "queued", "hosts"] as const) sum[key] += result[key];
    log(
      `${query}: ads=${result.ads} new=${result.queued} known=${result.known} repeats=${result.repeats} no_day_to_come=${result.skipped} elsewhere=${result.elsewhere} not_for_us=${result.rejected} unreadable=${result.unreadable} new_advertisers=${result.hosts}`,
    );
  }
  log(
    `${stopped ? "Stopped after" : "Did"} ${sum.searches} of ${due.length} searches: ${sum.ads} ads, ${sum.queued} new posts to review, ${sum.hosts} new advertisers.`,
  );
  return { ok: !stopped && (sum.searches > 0 || due.length < SEARCHES.length || due.length === 0) };
}

// ---- the advertisers, for a person ----

export interface AdHost {
  pageId: string;
  name: string;
  instagram: string | null;
  adUrl: string;
  words: string;
}

/** Those a person has not decided on: the ones with an Instagram name first, the newest first. One we read now is not among them, and of two pages with one account the list has one. */
export const adHosts = (db: Database) =>
  db
    .query(
      `SELECT page_id AS pageId, name, instagram, ad_url AS adUrl, words FROM ad_host
       WHERE rejected_at IS NULL AND NOT EXISTS (SELECT 1 FROM instagram_account a WHERE a.name = ad_host.instagram)
         AND NOT EXISTS (SELECT 1 FROM ad_host twin WHERE twin.instagram = ad_host.instagram AND twin.page_id < ad_host.page_id)
       ORDER BY instagram IS NULL, found_at DESC, page_id`,
    )
    .all() as AdHost[];

/** Why the newest try of a search did not work, for each search that failed. One that we no longer do is not tried again, so it is not told. */
export const failedSearches = (db: Database) =>
  (
    db.query("SELECT query, last_failure AS failure FROM ad_search WHERE last_failure IS NOT NULL ORDER BY query").all() as {
      query: string;
      failure: string;
    }[]
  ).filter(({ query }) => SEARCHES.includes(query));

/** Says that an advertiser, with every page of its account, is not for us, or with null takes that back. False when there is no such one. */
export const setAdHostRejected = (db: Database, pageId: string, at: Date | null): boolean =>
  db
    .query("UPDATE ad_host SET rejected_at = ?1 WHERE page_id = ?2 OR instagram = (SELECT instagram FROM ad_host WHERE page_id = ?2)")
    .run(at?.toISOString() ?? null, pageId).changes > 0;

/** Puts the advertiser's account with those we read, under the name a person saw or typed, and answers the name. */
export function followAdHost(db: Database, pageId: string, typed: string, now: Date): { name: string } | { error: "bad_name" | "unknown" } {
  const name = accountName(typed.trim());
  if (name === null) return { error: "bad_name" };
  return db
    .transaction((): ReturnType<typeof followAdHost> => {
      if (db.query("UPDATE ad_host SET instagram = ? WHERE page_id = ?").run(name, pageId).changes === 0) return { error: "unknown" };
      // An earlier no to another page of this account would keep its ads out.
      db.query("UPDATE ad_host SET rejected_at = NULL WHERE instagram = ?").run(name);
      addAccounts(db, name, now);
      return { name };
    })
    .immediate();
}
