/** Strings shared by many screens. Every user-facing string lives under src/copy. */
export const common = {
  back: "Back",
  close: "Close",
  retry: "Try again",
  continue: "Continue",
  cancel: "Cancel",
  save: "Save",
  done: "Done",
  loading: "Loading",
  offlineBar: "You're offline. Showing what we saved.",
  /** The 112 strip on the report form and the safety page. */
  emergency: {
    text: "In danger now? Call 112",
    button: "Call 112",
    label: "Call 112, emergency, opens your phone",
  },
  /** Said to a member the stop rule has caught, on the Go sheet and the You tab. Sign-in, browsing, settings and delete still work. */
  groupingStopped: "Grouping has stopped for your account. You can still browse shows.",
  errorTitle: "That didn't work",
  errorOffline: "You're offline. Check your connection and try again.",
  errorServer: "Something went wrong on our side. Try again in a moment.",
  errorRateLimited: "Too many tries. Wait a moment and try again.",
  errorGeneric: "Something went wrong. Try again.",
  /** A screen failed to draw and the route's error boundary took its place. */
  /** The server's minimum app version is newer than this build. */
  updateRequired: {
    title: "Update Turnout",
    body: "This version of Turnout no longer works. Update the app to carry on.",
    noStore: "This version of Turnout no longer works. Install the latest version to carry on.",
    button: "Update",
  },
  routeError: { message: "This screen didn't load. Try again, or go back to Home.", home: "Go to Home" },
  stepOf: (n: number, total: number) => `${n} of ${total}`,
  categories: { comedy: "Stand-up comedy", music: "Live music", theatre: "Theatre", other: "Live event" },
} as const;
