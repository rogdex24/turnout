import { z } from "zod";

/**
 * What the app and the site count for everyone, so a host can be shown how many people looked and we can see what people search
 * for. PostHog is separate: it hears only from people who share usage data. These rows never name a member.
 */

/** `reel_seen` is a reel that settled on screen; `reel_watched` is one that played for `REEL_WATCHED_SECONDS`. */
export const VIEW_KINDS = ["event", "host", "reel_seen", "reel_watched", "host_website", "host_instagram"] as const;
export const viewKindSchema = z.enum(VIEW_KINDS);
export type ViewKind = z.infer<typeof viewKindSchema>;

export const REEL_WATCHED_SECONDS = 3;

/** Where the person came from. `place` is the page of a place to go, `link` is a shared or outside link, `notice` a push or a notice. */
export const APP_VIEW_SOURCES = ["home", "search", "reel", "event", "host", "saved", "picks", "place", "link", "notice"] as const;
export const appViewSourceSchema = z.enum(APP_VIEW_SOURCES);
export type AppViewSource = z.infer<typeof appViewSourceSchema>;

/** `site` is written by the server for a page it served, never sent by the app. */
export const VIEW_SOURCES = [...APP_VIEW_SOURCES, "site"] as const;
export type ViewSource = (typeof VIEW_SOURCES)[number];

export const viewSchema = z.object({ kind: viewKindSchema, id: z.string().min(1).max(64), source: appViewSourceSchema }).strict();
export type View = z.infer<typeof viewSchema>;

export const SEARCH_TEXT_MAX = 100;

/**
 * One search. The client makes the id when the person starts typing and sends the row again as they go on, so the last version
 * wins and half-typed words are not counted. `results` is the number of exact matches: "closest matches" count as 0.
 */
export const searchLogSchema = z
  .object({
    id: z.uuid(),
    text: z.string().trim().min(1).max(SEARCH_TEXT_MAX),
    results: z.number().int().min(0).max(100_000),
    openedEventId: z.string().min(1).max(64).nullable(),
  })
  .strict();
export type SearchLog = z.infer<typeof searchLogSchema>;

/** Where a search was typed. */
export const SEARCH_PLACES = ["app", "map"] as const;
export type SearchPlace = (typeof SEARCH_PLACES)[number];

export const STATS_MAX_VIEWS = 100;
export const STATS_MAX_SEARCHES = 20;

/**
 * POST /stats: a batch from the app. Answers 204. A view of something we do not show, or past the daily limit, is
 * skipped, so one stale row never loses the batch.
 * `id` is the batch's own: the app sends a batch again under the same id when no answer came, and the server counts it once.
 */
export const statsRequestSchema = z
  .object({
    id: z.uuid(),
    views: z.array(viewSchema).max(STATS_MAX_VIEWS),
    searches: z.array(searchLogSchema).max(STATS_MAX_SEARCHES),
  })
  .strict();
export type StatsRequest = z.infer<typeof statsRequestSchema>;

/** POST /stats takes no query. */
export const statsQuerySchema = z.object({}).strict();
