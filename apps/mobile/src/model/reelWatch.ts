import { REEL_WATCHED_SECONDS } from "@turnout/contract/app/stats";

/** Where the person went from a reel: another reel, the event beside it, or out of the tab or the app. */
export type ReelExit = "next" | "back" | "event" | "left";

/** Where the person is, seen from one reel: on it, or where they went. */
export type ReelPlace = "here" | ReelExit;

/** `settledIndex` is the reel that came to rest on screen. A reel the finger is only dragging past has not. */
export function reelPlace(at: { index: number; settledIndex: number; onTab: boolean; eventOpen: boolean }): ReelPlace {
  if (!at.onTab) return "left";
  if (at.settledIndex !== at.index) return at.settledIndex > at.index ? "next" : "back";
  return at.eventOpen ? "event" : "here";
}

/** One visit to one reel, from when it settles on screen until the person is elsewhere. Times are in ms and come from the caller. */
export interface ReelVisit {
  /** Its place in the feed, 1 for the first. */
  position: number;
  /** How long the video played, up to the last time it stopped. */
  playedMs: number;
  /** When the video last began to move, null while it stands still. */
  since: number | null;
  /** The video played at all. A reel that never did was broken, not skipped. */
  started: boolean;
}

export const openVisit = (position: number): ReelVisit => ({ position, playedMs: 0, since: null, started: false });

const playedMs = (visit: ReelVisit, now: number) => visit.playedMs + (visit.since === null ? 0 : Math.max(0, now - visit.since));

/** The video began to move, or stopped: a pause, another tab, the background. Only moving time counts. */
export function runVisit(visit: ReelVisit, running: boolean, now: number): ReelVisit {
  if (running) return visit.since === null ? { ...visit, since: now, started: true } : visit;
  return { ...visit, playedMs: playedMs(visit, now), since: null };
}

/** How much longer the video has to play before the reel counts as watched. 0 once it has. */
export const untilWatchedMs = (visit: ReelVisit, now: number): number => Math.max(0, REEL_WATCHED_SECONDS * 1000 - playedMs(visit, now));

/** What a finished visit was. A reel that goes away under the person (the feed closed, the reel expired) was left. */
export function closeVisit(visit: ReelVisit, place: ReelPlace, now: number) {
  return {
    position: visit.position,
    seconds: Math.round(playedMs(visit, now) / 100) / 10,
    started: visit.started,
    exit: place === "here" ? ("left" as const) : place,
  };
}
