import type { SearchLog } from "@turnout/contract/app/stats";
import { scrubTyped } from "@turnout/contract/scrub";
import { randomUUID } from "expo-crypto";
import { useEffect, useEffectEvent, useRef } from "react";
import { telemetry } from "@/analytics";
import { countSearch, type Found } from "@/model/searchLog";
import { useDeps } from "@/providers/AppProviders";

/** Results count once they have stood this long, so the words on the way to a search do not. */
export const SEARCH_SETTLE_MS = 1_000;

export interface SearchLogInput {
  /** What is in the field now, as it is searched for. */
  typed: string;
  /** What is on screen and for which text, or null for no results. While the next ones load, this is the last answer. */
  found: Found | null;
  /** Counts it without the wait: the person pressed Search, or the screen says we have noted it. */
  atOnce: boolean;
  /** Search is what the person sees. An answer that comes while something else is over it has not been seen. */
  front: boolean;
}

/**
 * Counts each search on our own server, and once more for people who share usage data (`searched`) when it is over: the field was cleared,
 * another search was counted, or the person left. Opening an event ends the search too: what is typed after that is another one.
 */
export function useSearchLog({ typed, found, atOnce, front }: SearchLogInput) {
  const { prefs, stats } = useDeps();
  const current = useRef<SearchLog | null>(null);
  /** What was in the field when an event was opened. Until that changes, no answer to it is counted. */
  const openedAt = useRef<string | null>(null);
  const settled = found !== null && found.text === typed ? found : null;

  const report = (over: SearchLog | null) => {
    if (over === null) return;
    telemetry(prefs).track("searched", { text: scrubTyped(over.text), results: over.results, opened: over.openedEventId !== null });
  };
  const end = () => {
    report(current.current);
    current.current = null;
    openedAt.current = null;
  };
  const count = (what: Found, openedEventId: string | null = null) => {
    const { search, ended } = countSearch(current.current, what, randomUUID, openedEventId);
    report(ended);
    if (search === current.current) return;
    current.current = search;
    stats.search(search);
  };
  const countSettled = (what: Found) => {
    if (openedAt.current !== typed) count(what);
  };

  // At once and not when the next search is counted: the person can be back at the same words by then.
  const onTyped = useEffectEvent((now: string) => {
    if (openedAt.current !== null && openedAt.current !== now) end();
  });
  useEffect(() => onTyped(typed), [typed]);

  const onSettled = useEffectEvent(countSettled);
  const [text, results] = [settled?.text, settled?.results];
  useEffect(() => {
    if (!front || text === undefined || results === undefined) return;
    const timer = setTimeout(() => onSettled({ text, results }), atOnce ? 0 : SEARCH_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [text, results, atOnce, front]);

  // A screen the person leaves is behind the next one by the time it goes away, so this keeps what they last had in front of them.
  const seen = useRef<Found | null>(null);
  useEffect(() => {
    if (front) seen.current = settled;
  });
  const onLeave = useEffectEvent(() => {
    if (seen.current !== null) countSettled(seen.current);
    end();
  });
  useEffect(() => () => onLeave(), []);

  return {
    /** An event was opened from the results on screen. */
    opened: (eventId: string) => {
      if (found === null) return;
      count(found, eventId);
      openedAt.current = typed;
    },
    /** The field is empty: what is typed next is another search. */
    cleared: end,
  };
}
