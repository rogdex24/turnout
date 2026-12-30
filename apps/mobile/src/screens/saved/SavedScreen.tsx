import { useFollow, useFollows, useSaveEvent, useSaves } from "@/api/activity";
import { resumeReads } from "@/api/queryClient";
import { pendingRead } from "@/model/apiError";
import { useHeldError } from "@/providers/useHeldError";
import { moments } from "@/ui/moments";
import { type SavedState, SavedView } from "./SavedView";

export interface SavedScreenProps {
  onOpenEvent: (eventId: string) => void;
  onOpenHost: (hostId: string) => void;
  onFindEvents: () => void;
}

/** The Saved tab on live data: GET /saves and GET /follows, split into hosts and series. */
export function SavedScreen(props: SavedScreenProps) {
  const saves = useSaves();
  const follows = useFollows();
  const follow = useFollow();
  const save = useSaveEvent();
  let state: SavedState;
  if (saves.data && follows.data) {
    state = {
      status: "ready",
      // One list by time. What is not listed any more stays where the person knows it.
      saves: [...saves.data.saves, ...(saves.data.gone ?? [])].sort((a, b) => Date.parse(a.startsAt) - Date.parse(b.startsAt)),
      hosts: follows.data.follows.filter((entry) => entry.kind === "organiser"),
      series: follows.data.follows.filter((entry) => entry.kind === "series"),
    };
  } else {
    const read = saves.isError ? pendingRead(saves) : pendingRead(follows);
    state = read.status === "loading" ? { status: "loading" } : { status: "error", kind: read.kind };
  }
  const heldState = useHeldError(state);
  return (
    <SavedView
      state={heldState}
      {...props}
      onRemove={(event) => {
        moments.selection();
        save.mutate({ event, saved: false }, { onError: () => moments.error() });
      }}
      onUnfollowSeries={(entry) => {
        moments.selection();
        follow.mutate({ follow: entry, followed: false }, { onError: () => moments.error() });
      }}
      onRetry={() => {
        resumeReads();
        void saves.refetch();
        void follows.refetch();
      }}
    />
  );
}
