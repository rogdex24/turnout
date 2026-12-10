export const reels = {
  title: "Reels",
  save: "Save reel",
  saved: "Saved. Tap to remove",
  /** Read by screen readers on the reel page: what the video is about, and where the event is. */
  about: (title: string, when: string) => `About ${title}, ${when}`,
  swipeHint: "Swipe left for the event",
  openShow: "Opens the event",
  loading: "Loading reels",
  empty: { title: "No reels yet", body: "Reels from upcoming events will show here." },
  video: { playing: "Reel from Instagram, playing", paused: "Reel from Instagram, paused" },
  playPause: "Plays or pauses the video",
  /** The credit on every reel and the way out of a broken one: the reel on Instagram itself. */
  viewOnInstagram: "View on Instagram",
  /** Over a reel whose embed would not play (a login wall, a removed post, too many requests). */
  broken: "This reel won't play here.",
  retry: "Try again",
  more: { loading: "Loading more reels", failed: "We couldn't load more reels.", retry: "Try again" },
} as const;
