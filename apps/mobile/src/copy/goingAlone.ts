/** Every user-facing string lives under src/copy. "I'm going alone" on the event page. */
export const goingAlone = {
  count: (n: number) => `${n} going alone through Turnout`,
  action: "I'm going alone",
  marked: "You're going alone. Others see only the count, never your name.",
  tellHost: "Tell the host my first name so someone can greet me",
  tellHostSub:
    "We pass your first name to the host's team for this event only, from a day before it starts. We delete it when the event ends.",
  undo: "I'm not going alone",
  failed: "We couldn't save that. Try again.",
} as const;
