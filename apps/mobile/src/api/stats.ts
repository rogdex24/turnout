import {
  type AppViewSource,
  type SearchLog,
  STATS_MAX_SEARCHES,
  STATS_MAX_VIEWS,
  type StatsRequest,
  type View,
  type ViewKind,
} from "@turnout/contract/app/stats";
import { randomUUID } from "expo-crypto";
import { z } from "zod";
import { isApiError } from "../model/apiError";
import type { ApiClient } from "./client";

/**
 * Our own count of what people look at and search for, which hosts are shown. It covers every signed-in member, whatever they said
 * to sharing usage data, as the privacy notice says.
 */
export interface Stats {
  view(kind: ViewKind, id: string, source: AppViewSource): void;
  /** One search, or a newer version of it under the same id: the server keeps the newest. */
  search(row: SearchLog): void;
  /** Sends what is waiting now. Never throws. */
  flush(): Promise<void>;
  /** Drops what is waiting, so the next person on the phone does not send it. */
  clear(): void;
}

/** A batch goes this long after its first row. */
export const SEND_AFTER_MS = 5_000;
/** Or at once when this many rows wait. */
export const SEND_AT = 50;
/** Rows kept for a later try while the server cannot be reached. */
export const KEEP_AT_MOST = 200;

/**
 * A batch that got no answer, or a server error, waits for the next row, for the app to leave the screen or for the network to come
 * back. The server may have counted it, so it goes again as it was, under its own id. One the server refused would be refused again,
 * so it is dropped.
 */
export function createStats({ api, signedIn }: { api: ApiClient; signedIn: () => boolean }): Stats {
  // shortcut: kept in memory, so a killed app loses what is queued; write it to the phone if hosts' numbers come up short.
  let views: View[] = [];
  let searches: SearchLog[] = [];
  /** The batch on its way, or the one that got no answer. */
  let batch: StatsRequest | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sending: Promise<void> | null = null;

  const waiting = () => (batch === null ? 0 : batch.views.length + batch.searches.length) + views.length + searches.length;

  function stopTimer() {
    clearTimeout(timer);
    timer = undefined;
  }

  function added() {
    while (waiting() > KEEP_AT_MOST) (views.length > 0 ? views : searches).shift();
    if (waiting() >= SEND_AT) void flush();
    else timer ??= setTimeout(() => void flush(), SEND_AFTER_MS);
  }

  async function send(): Promise<void> {
    while (waiting() > 0) {
      batch ??= { id: randomUUID(), views: views.splice(0, STATS_MAX_VIEWS), searches: searches.splice(0, STATS_MAX_SEARCHES) };
      try {
        await api.request({ method: "POST", path: "/stats", body: batch, schema: z.void() });
      } catch (error) {
        const refused = isApiError(error) && error.status !== null && error.status < 500;
        if (!refused) return;
      }
      batch = null;
    }
  }

  function flush(): Promise<void> {
    stopTimer();
    sending ??= send().finally(() => {
      sending = null;
    });
    return sending;
  }

  return {
    view(kind, id, source) {
      if (!signedIn()) return;
      views.push({ kind, id, source });
      added();
    },
    search(row) {
      if (!signedIn()) return;
      searches.push(row);
      added();
    },
    flush,
    clear() {
      batch = null;
      views = [];
      searches = [];
      stopTimer();
    },
  };
}
