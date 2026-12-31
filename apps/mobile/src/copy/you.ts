/** The You tab: the account, what we hold, and the way out. */
export const you = {
  title: "You",
  profile: "Your profile",
  notifications: "Notifications",
  location: { title: "Location", on: "On", off: "Off" },
  game: { title: "A game for your table", sub: "Three or four people, 15 minutes" },
  privacy: { title: "Privacy notice", sub: (version: string) => `Version ${version}` },
  terms: { title: "Terms of use", sub: "Includes the rules for reviews" },
  grievance: "Grievance officer",
  usage: {
    title: "Share usage data",
    sub: "Helps us fix what's broken. Never your name or number.",
  },
  signOut: "Sign out",
  deleteAccount: "Delete account",
  sections: { account: "Your account", about: "About", leave: "Leaving" },
} as const;
