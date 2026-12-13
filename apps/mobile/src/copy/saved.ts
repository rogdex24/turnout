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
  loading: "Loading what you saved",
} as const;
