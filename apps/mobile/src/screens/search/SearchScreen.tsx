import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { searchQuery } from "@/api/events";
import { pendingRead, stalledOffline } from "@/model/apiError";
import { searchText } from "@/model/searchLog";
import { useApi } from "@/providers/hooks";
import { type SearchState, SearchView } from "./SearchView";
import { useSearchLog } from "./useSearchLog";

/** The server is asked this long after the last key. */
export const SEARCH_AFTER_MS = 300;
const MIN_LETTERS = 2;

/** The text the server is asked for. `fresh` is the first one since the field held too little, so there are no last results to keep up. */
interface Asked {
  text: string;
  fresh: boolean;
}
const ask =
  (text: string) =>
  (last: Asked): Asked =>
    last.text === text ? last : { text, fresh: text === "" || last.text === "" };

export interface SearchScreenProps {
  onBack: () => void;
  onOpenEvent: (eventId: string) => void;
  /** False while another screen is over this one: no search is counted. */
  front?: boolean;
}

/** Search on live data: what is typed is asked for as the person goes, and each search is counted (`useSearchLog`). */
export function SearchScreen({ onBack, onOpenEvent, front = true }: SearchScreenProps) {
  const api = useApi();
  const [value, setValue] = useState("");
  const [asked, setAsked] = useState<Asked>({ text: "", fresh: true });
  const [submitted, setSubmitted] = useState<string | null>(null);
  const typed = searchText(value);
  const wanted = typed.length < MIN_LETTERS ? "" : typed;

  useEffect(() => {
    const timer = setTimeout(() => setAsked(ask(wanted)), SEARCH_AFTER_MS);
    return () => clearTimeout(timer);
  }, [wanted]);

  const answer = useQuery({
    ...searchQuery(api, asked.text),
    enabled: asked.text !== "",
    placeholderData: asked.fresh ? undefined : keepPreviousData,
  });

  let state: SearchState;
  if (wanted === "") state = { status: "idle" };
  // The last results would stay up under the new text for as long as there is no network.
  else if (stalledOffline({ isPending: answer.isPlaceholderData, fetchStatus: answer.fetchStatus, failureCount: answer.failureCount }))
    state = { status: "error", kind: "offline" };
  else if (answer.data) state = { status: "ready", ...answer.data };
  else state = pendingRead(answer);

  const found = state.status === "ready" ? { text: state.text, results: state.closest ? 0 : state.total } : null;
  const nothing = state.status === "ready" && state.events.length === 0;
  const log = useSearchLog({ typed, found, atOnce: nothing || submitted === typed, front });

  return (
    <SearchView
      value={value}
      onChangeText={(next) => {
        setValue(next);
        if (searchText(next) !== submitted) setSubmitted(null);
        if (searchText(next) === "") log.cleared();
      }}
      onSubmit={() => {
        setSubmitted(typed);
        setAsked(ask(wanted));
      }}
      state={state}
      onOpenEvent={(eventId) => {
        log.opened(eventId);
        onOpenEvent(eventId);
      }}
      onRetry={() => void answer.refetch()}
      onBack={onBack}
    />
  );
}
