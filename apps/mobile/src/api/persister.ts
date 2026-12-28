import type { DehydrateOptions } from "@tanstack/react-query";
import type { PersistedClient, Persister } from "@tanstack/react-query-persist-client";
import type { ApiEventDetail } from "@turnout/contract/events";
import { isApiError } from "../model/apiError";
import { istDate } from "../model/eventList";
import { isPersistedKey, keyStartsWith, queryKeys } from "./keys";
import type { KeyValueStore } from "./prefs";

const DAY_MS = 86_400_000;

export const CACHE_STORE_KEY = "turnout-query-cache";

/** The disk cache is only valid for this app version and this person. A different build or a different account starts empty. */
export function cacheBuster(appVersion: string, userId: string | null): string {
  return `${appVersion}:${userId ?? "none"}`;
}

/**
 * A query whose last refresh failed still holds its last good answer, so that answer is kept too. No mutation is written to disk:
 * the ones that were replayed after a restart (check-in, thread, feedback, report) left with go-together.
 */
export const dehydrateOptions: DehydrateOptions = {
  shouldDehydrateQuery: (query) => query.state.data !== undefined && isPersistedKey(query.queryKey),
  shouldDehydrateMutation: () => false,
};

/** Event pages kept on disk, soonest first: about 150 KB. */
const PAGES_ON_DISK = 50;

/**
 * The event pages worth keeping: not over since yesterday, so a late night still has its page, and the soonest when there are many. Never one
 * the server has since said is gone, or the next start would show it as on.
 */
function pagesToKeep(queries: DehydratedQuery[], now: number): Set<DehydratedQuery> {
  const start = (query: DehydratedQuery) => (query.state.data as ApiEventDetail).starts_at_local;
  const recent = (query: DehydratedQuery) => {
    const { ends_at } = query.state.data as ApiEventDetail;
    return start(query) >= istDate(now - DAY_MS) || (ends_at !== null && Date.parse(ends_at) >= now - DAY_MS);
  };
  const gone = ({ state }: DehydratedQuery) => isApiError(state.error) && state.error.kind === "not_found";
  const pages = queries.filter((query) => keyStartsWith(query.queryKey, queryKeys.eventDetails()) && recent(query) && !gone(query));
  return new Set(pages.sort((a, b) => (start(a) < start(b) ? -1 : 1)).slice(0, PAGES_ON_DISK));
}

/**
 * The events list is an infinite query; only its first page goes to disk, so an offline start does not replay a long scroll. Of the event
 * pages only those in `pagesToKeep` go.
 */
export function trimForDisk(client: PersistedClient, now = Date.now()): PersistedClient {
  const pages = pagesToKeep(client.clientState.queries, now);
  const kept = client.clientState.queries.filter((query) => !keyStartsWith(query.queryKey, queryKeys.eventDetails()) || pages.has(query));
  const queries = kept.map(asLastGoodAnswer).map((query) => {
    if (!keyStartsWith(query.queryKey, ["events", "list"])) return query;
    const data = query.state.data as { pages?: unknown[]; pageParams?: unknown[] } | undefined;
    if (!data?.pages) return query;
    return {
      ...query,
      state: { ...query.state, data: { pages: data.pages.slice(0, 1), pageParams: (data.pageParams ?? []).slice(0, 1) } },
    };
  });
  return { ...client, clientState: { ...client.clientState, queries } };
}

type DehydratedQuery = PersistedClient["clientState"]["queries"][number];

/** A failed refresh is not worth restoring: the next start shows the last good answer and asks again. */
function asLastGoodAnswer(query: DehydratedQuery): DehydratedQuery {
  if (query.state.status !== "error") return query;
  return { ...query, state: { ...query.state, status: "success", error: null, fetchFailureCount: 0, fetchFailureReason: null } };
}

export interface PersisterOptions {
  throttleMs?: number;
  /**
   * The buster to stamp on each write. The provider only reads its own buster once, at start, so a person who signs in during this run
   * would otherwise leave a file stamped for nobody and lose it at the next start.
   */
  buster?: () => string;
  /**
   * Whether anyone is signed in. A write that lands after sign-out (a query that settled late, or a cache event the wipe itself
   * caused) would put the last person's data back on disk, so while this says no, nothing is written.
   */
  signedIn?: () => boolean;
}

/** Writes the cache to the (encrypted) store at most once per `throttleMs`; the last state always lands. */
export function createCachePersister(store: KeyValueStore, { throttleMs = 1000, buster, signedIn }: PersisterOptions = {}): Persister {
  let pending: PersistedClient | null = null;
  let timer: ReturnType<typeof setTimeout> | null = null;

  function flush() {
    timer = null;
    if (pending === null) return;
    if (signedIn && !signedIn()) {
      pending = null;
      return;
    }
    const value = trimForDisk(pending);
    if (buster) value.buster = buster();
    pending = null;
    store.set(CACHE_STORE_KEY, JSON.stringify(value));
  }

  return {
    persistClient(client) {
      pending = client;
      if (timer === null) timer = setTimeout(flush, throttleMs);
    },
    restoreClient() {
      const raw = store.getString(CACHE_STORE_KEY);
      if (raw === undefined) return undefined;
      try {
        return JSON.parse(raw) as PersistedClient;
      } catch {
        store.remove(CACHE_STORE_KEY);
        return undefined;
      }
    },
    removeClient() {
      pending = null;
      if (timer !== null) clearTimeout(timer);
      timer = null;
      store.remove(CACHE_STORE_KEY);
    },
  };
}
