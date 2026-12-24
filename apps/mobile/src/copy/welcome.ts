export const welcome = {
  wordmark: "Turnout",
  /** What the last page says about who is on the app. Plain about what is checked, and it does not use the word for a passed check. */
  trust: "Everyone signs in with a phone number.",
  skip: "Skip",
  next: "Next",
  /** The slide on the last page. */
  start: "Slide to turn up",
  cards: [
    {
      headline: "You're\ninvited",
      // The last words stay together, so no line is one word.
      body: "To board games, run clubs, casual sport and workshops in Hyderabad, where new\u00a0faces\u00a0are\u00a0the\u00a0point.",
    },
    {
      headline: "Know before\nyou walk in",
      body: "Hosts tell newcomers where to find them, what to bring and how the first time goes.",
    },
    {
      headline: "It starts when\nyou turn up",
      body: "Read how it felt for people who went. Then go and meet yours.",
    },
  ],
} as const;
