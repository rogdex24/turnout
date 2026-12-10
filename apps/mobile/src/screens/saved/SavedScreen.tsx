import { useFollows, useSaves } from "@/api/activity";
import { pendingRead } from "@/model/apiError";
import { type SavedState, SavedView } from "./SavedView";

export interface SavedScreenProps {
  onOpenEvent: (eventId: string) => void;
  onOpenHost: (hostId: string) => void;
  onFindEvents: () => void;
}

/** The Saved tab on live data: GET /saves and the organisers in GET /follows (series follows have no UI this wave). */
export function SavedScreen(props: SavedScreenProps) {
  const saves = useSaves();
  const follows = useFollows();
  let state: SavedState;
  if (saves.data && follows.data) {
    state = {
      status: "ready",
      saves: saves.data.saves,
      hosts: follows.data.follows.filter((follow) => follow.kind === "organiser"),
    };
  } else {
    const read = saves.isError ? pendingRead(saves) : pendingRead(follows);
    state = read.status === "loading" ? { status: "loading" } : { status: "error", kind: read.kind };
  }
  return (
    <SavedView
      state={state}
      {...props}
      onRetry={() => {
        void saves.refetch();
        void follows.refetch();
      }}
    />
  );
}
