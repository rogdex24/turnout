/** The You tab: the account, what we hold, and the way out. */
export const you = {
  title: "You",
  profile: "Your profile",
  notifications: "Notifications",
  privacy: { title: "Privacy notice", sub: (version: string) => `Version ${version}` },
  grievance: "Grievance officer",
  usage: {
    title: "Share usage data",
    sub: "Helps us fix what's broken. Never your name or number.",
  },
  signOut: "Sign out",
  deleteAccount: "Delete account",
  sections: { account: "Your account", about: "About", leave: "Leaving" },
} as const;
