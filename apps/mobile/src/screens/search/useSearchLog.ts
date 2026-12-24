import type { SearchLog } from "@turnout/contract/app/stats";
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
}

/**
 * Counts each search on our own server, and once more for people who share usage data (`searched`) when it is over: the field was cleared,
 * another search was counted, or the person left.
 */
export function useSearchLog({ typed, found, atOnce }: SearchLogInput) {
  const { prefs, stats } = useDeps();
  const current = useRef<SearchLog | null>(null);
  const settled = found !== null && found.text === typed ? found : null;

  const report = (over: SearchLog | null) => {
    if (over === null) return;
    telemetry(prefs).track("searched", { text: over.text, results: over.results, opened: over.openedEventId !== null });
  };
  const count = (what: Found, openedEventId: string | null = null) => {
    const { search, ended } = countSearch(current.current, what, randomUUID, openedEventId);
    report(ended);
    if (search === current.current) return;
    current.current = search;
    stats.search(search);
  };
  const end = () => {
    report(current.current);
    current.current = null;
  };

  const onSettled = useEffectEvent((what: Found) => count(what));
  const [text, results] = [settled?.text, settled?.results];
  useEffect(() => {
    if (text === undefined || results === undefined) return;
    const timer = setTimeout(() => onSettled({ text, results }), atOnce ? 0 : SEARCH_SETTLE_MS);
    return () => clearTimeout(timer);
  }, [text, results, atOnce]);

  const onLeave = useEffectEvent(() => {
    if (settled !== null) count(settled);
    end();
  });
  useEffect(() => () => onLeave(), []);

  return {
    /** An event was opened from the results on screen. */
    opened: (eventId: string) => {
      if (found !== null) count(found, eventId);
    },
    /** The field is empty: what is typed next is another search. */
    cleared: end,
  };
}
