import { useState } from "react";

/** True while `now` came straight from `from`: the person did it a moment ago, so it is worth a celebration. False on the first draw. */
export function useTurned<State extends string>(now: State, from: State): boolean {
  const [seen, setSeen] = useState({ now, turned: false });
  if (seen.now === now) return seen.turned;
  const turned = seen.now === from;
  setSeen({ now, turned });
  return turned;
}
