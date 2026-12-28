/** Every user-facing string lives under src/copy. The Saved tab. */
export const saved = {
  title: "Saved",
  events: "Events you saved",
  hosts: "Hosts you follow",
  noEvents: "Nothing saved yet.",
  noHosts: "You don't follow any hosts yet.",
  series: "Series you follow",
  seriesSub: "New dates come to you",
  unfollow: "Unfollow",
  unfollowLabel: (name: string) => `Stop following ${name}`,
  findEvents: "Find something on Events",
  findHosts: "Find a host on Events",
  calledOff: "Called off",
  /** No site lists it, and nobody said why, so it is never called "called off". */
  delisted: "No longer listed. Check with the organiser before you go.",
  remove: "Remove",
  removeLabel: (title: string) => `Remove ${title} from Saved`,
  loading: "Loading what you saved",
} as const;
