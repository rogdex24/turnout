import { useState } from "react";

/**
 * A read that failed and is tried again goes back to loading. The screen keeps its error through that, marked `retrying`, so Try again
 * does not swap the page for its placeholder and back.
 */
export function useHeldError<S extends { status: string }>(state: S): S | (Extract<S, { status: "error" }> & { retrying: true }) {
  const [held, setHeld] = useState<Extract<S, { status: "error" }> | null>(null);
  const error = state.status === "error" ? (state as Extract<S, { status: "error" }>) : null;
  if (error !== null) {
    if (held === null || JSON.stringify(held) !== JSON.stringify(error)) setHeld(error);
  } else if (state.status !== "loading" && held !== null) setHeld(null);
  return state.status === "loading" && held !== null ? { ...held, retrying: true } : state;
}
