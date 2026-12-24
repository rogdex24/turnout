import type { Reel } from "@turnout/contract/app/reels";
import { useEffect, useEffectEvent, useRef } from "react";
import { telemetry } from "@/analytics";
import { closeVisit, openVisit, type ReelPlace, type ReelVisit, runVisit, untilWatchedMs } from "@/model/reelWatch";
import { useDeps } from "@/providers/AppProviders";

export interface ReelVisitInput {
  reel: Reel;
  /** Its place in the feed, 1 for the first. */
  position: number;
  place: ReelPlace;
  /** Its video is moving now. */
  running: boolean;
}

/** Counts each visit to a reel: seen when it settles, watched after 3 seconds of play, and one `reel_viewed` when the person is elsewhere. */
export function useReelVisit({ reel, position, place, running }: ReelVisitInput): void {
  const { prefs, stats } = useDeps();
  const current = useRef<{ reel: Reel; visit: ReelVisit; watched: boolean } | null>(null);
  // The list gives a page another reel without mounting it again, so a visit goes with the reel's id and keeps its own reel.
  const visiting = place === "here" ? reel.id : null;

  const begin = useEffectEvent(() => {
    current.current = { reel, visit: openVisit(position), watched: false };
    stats.view("reel_seen", reel.id, "reel");
  });
  const end = useEffectEvent(() => {
    const ended = current.current;
    if (ended === null) return;
    current.current = null;
    telemetry(prefs).track("reel_viewed", {
      reel_id: ended.reel.id,
      event_id: ended.reel.eventId,
      host_id: ended.reel.hostId ?? null,
      ...closeVisit(ended.visit, place, Date.now()),
    });
  });
  useEffect(() => {
    if (visiting === null) return;
    begin();
    return () => end();
  }, [visiting]);

  const watched = useEffectEvent(() => {
    if (current.current === null || current.current.watched) return;
    current.current.watched = true;
    stats.view("reel_watched", current.current.reel.id, "reel");
  });
  useEffect(() => {
    if (visiting === null || !running || current.current === null) return;
    const run = (on: boolean) => {
      if (current.current !== null) current.current.visit = runVisit(current.current.visit, on, Date.now());
    };
    run(true);
    const timer = setTimeout(() => watched(), untilWatchedMs(current.current.visit, Date.now()));
    return () => {
      clearTimeout(timer);
      run(false);
    };
  }, [visiting, running]);
}
