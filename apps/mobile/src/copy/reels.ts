export const reels = {
  title: "Reels",
  save: "Save reel",
  saved: "Saved. Tap to remove",
  /** Read by screen readers on the reel page: what the video is about, and where the show is. */
  about: (title: string, when: string) => `About ${title}, ${when}`,
  swipeHint: "Swipe left for the show",
  openShow: "Opens the show",
  loading: "Loading reels",
  empty: { title: "No reels yet", body: "Reels from upcoming shows will show here." },
  video: "Reel from Instagram",
  playPause: "Plays or pauses the video",
} as const;
