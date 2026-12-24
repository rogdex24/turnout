/** The words on the invite card, which the welcome pages show and the profile step puts a name on. */
export const invite = {
  kind: "Invite",
  forLine: "This one is for",
  you: "You",
  city: "Hyderabad",
  admit: "Admit one",
  /** The card on the name step, before a name is typed. */
  cardEmpty: "Turnout invite with room for your name. Hyderabad. Admit one.",
  /** Under the card as the app opens: after sign-up, and for a member who came back. */
  youreIn: "You're in",
  welcomeBack: "Welcome back",
  cardLabel: (name: string) => `Turnout invite for ${name}. Hyderabad. Admit one.`,
  back: {
    title: "What hosts tell you",
    rows: ["Where to find them", "What to bring", "How the first time goes"],
    stub: "Before you go",
  },
} as const;
